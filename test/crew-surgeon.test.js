import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { buildTirionPrompt, changedRange, defaultGit, isProviderLimit, surgeon, tirionProfile, validatePilotS7727 } from '../src/crew/surgeon.js';

const issue = {
  key: 'AZabcdef-0123456789', rule: 'javascript:S7773', file: 'src/a.js', line: 3,
  message: 'Prefer `Number.parseInt` over `parseInt`.',
};

async function makeRepo() {
  const dir = await mkdtemp(join(tmpdir(), 'gs-surgeon-'));
  const git = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 'crew@example.invalid']);
  git(['config', 'user.name', 'Crew']);
  git(['config', 'commit.gpgsign', 'false']);
  execFileSync('mkdir', ['-p', join(dir, 'src')]);
  await writeFile(join(dir, 'src/a.js'), 'const a = 1;\nconst b = 2;\nconst n = parseInt(x);\nconst c = 3;\n');
  await writeFile(join(dir, 'src/b.js'), 'export const b = 1;\n');
  git(['add', '.']);
  git(['commit', '-q', '-m', 'init']);
  git(['checkout', '-q', '-b', 'night-shift/staging']);
  const config = loadConfig({ HOME: '/home/x', TARGET_DIR: dir });
  return { dir, git, config };
}

function fakeRunner(edit, stdout = JSON.stringify({ outcome: { status: 'success' }, usage: { turn: { estimated_usd_micros: 125000 } } })) {
  const inputs = [];
  return {
    inputs,
    async run(input) {
      inputs.push(input);
      await edit();
      return { status: 'completed', exitCode: 0, stdout, durationMs: 4200 };
    },
  };
}

const sandbox = { mode: 'local' };

test('S7773 numeric predicate guidance is added only for isNaN and isFinite messages', () => {
  const numeric = buildTirionPrompt({ ...issue, message: 'Do not use isNaN here.' });
  assert.match(numeric, /Global isNaN\(x\) and isFinite\(x\)/);
  const unrelated = buildTirionPrompt(issue);
  assert.doesNotMatch(unrelated, /Global isNaN\(x\) and isFinite\(x\)/);
  assert.doesNotMatch(buildTirionPrompt({ ...issue, rule: 'javascript:S1234', message: 'Use isNaN.' }), /Global isNaN\(x\)/);
});

test('the S7773 prompt keeps the fix on the issue line', () => {
  const prompt = buildTirionPrompt(issue);
  assert.match(prompt, /Make only the change that the message above asks for, and only on line 3\. Other kinds of problem on this line, and the same problem on other lines, have their own ticket: leave them exactly as they are\./);
});

test('other rules do not get the one-line rule', () => {
  const prompt = buildTirionPrompt({ ...issue, rule: 'javascript:S1234' });
  assert.doesNotMatch(prompt, /have their own ticket/);
});

test('surgeon commits a one-file fix on the fix branch', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const file = join(dir, 'src/a.js');
    const runner = fakeRunner(async () => {
      const text = await readFile(file, 'utf8');
      await writeFile(file, text.replace('parseInt(x)', 'Number.parseInt(x)'));
    }, JSON.stringify({ outcome: { status: 'success' }, usage: { turn: { estimated_usd_micros: 125000 } } }));
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.equal(out.ok, true, out.reason);
    assert.equal(out.branch, 'night-shift/fix-23456789');
    assert.equal(out.file, 'src/a.js');
    assert.deepEqual(out.changedRange, [3, 3]);
    assert.equal(out.linesChanged, 2);
    assert.deepEqual(out.tirion, {
      status: 'success', usd: 0.125, seconds: 4.2, provider: 'claude_code', providerRole: 'main', model: 'claude-opus-5-5',
      calls: 1, totalUsd: 0.125, attempts: [{ status: 'success', usd: 0.125, provider: 'main', model: 'claude-opus-5-5' }],
    });
    assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD']).trim(), out.branch);
    assert.equal(git(['rev-parse', 'HEAD']).trim(), out.commit);
    assert.equal(
      git(['log', '-1', '--format=%s']).trim(),
      'fix(javascript:S7773): Prefer `Number.parseInt` over `parseInt`. [src/a.js:3] (Graveyard Shift, written by Tirion)',
    );
    assert.equal(git(['status', '--porcelain']), '');
    const [input] = runner.inputs;
    assert.equal(input.task, buildTirionPrompt(issue, [], '', config.targetTestCommand));
    assert.equal(input.profile.id, 'tirion-surgeon');
    assert.deepEqual(input.parent, { agentId: 'surgeon' });
    assert.equal(input.sandbox, sandbox);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon refuses a change touching two files and removes the branch', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const runner = fakeRunner(async () => {
      await writeFile(join(dir, 'src/a.js'), 'changed\n');
      await writeFile(join(dir, 'src/b.js'), 'changed\n');
      await writeFile(join(dir, 'src/new.js'), 'new\n');
    });
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.equal(out.ok, false);
    assert.match(out.reason, /other files: src\/b\.js, src\/new\.js/);
    assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD']).trim(), 'night-shift/staging');
    assert.equal(git(['branch', '--list', 'night-shift/fix-*']).trim(), '');
    assert.equal(git(['status', '--porcelain']), '');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon validates the final committed diff after hooks, including moved, oversize and extra-file edits', async () => {
  for (const kind of ['moved', 'oversize', 'extra']) {
    const { dir, git, config } = await makeRepo();
    try {
      const hook = join(dir, '.git/hooks/pre-commit');
      const body = kind === 'moved'
        ? '#!/bin/sh\nprintf "hook-1\\nhook-2\\nhook-3\\nhook-4\\nhook-5\\nhook-6\\n" >> src/a.js\ngit add src/a.js\n'
        : kind === 'oversize'
        ? '#!/bin/sh\nprintf "x\\n%.0s" $(seq 1 30) > src/a.js\ngit add src/a.js\n'
        : '#!/bin/sh\nprintf "hook\\n" >> src/b.js\ngit add src/b.js\n';
      await writeFile(hook, body);
      await chmod(hook, 0o755);
      const out = await surgeon({ issue, config, git, runner: fakeRunner(fixA(dir)), sandbox });
      if (kind === 'moved') {
        assert.equal(out.ok, true, out.reason);
        assert.equal(out.baseCommit, git(['rev-parse', 'night-shift/staging']).trim());
        assert.deepEqual(out.changedRanges, out.changedRanges.map((r) => [r[0], r[1]]));
        assert.equal(out.linesChanged, 8);
        assert.equal(git(['rev-parse', `${out.commit}^`]).trim(), out.baseCommit);
      } else {
        assert.equal(out.ok, false);
        assert.match(out.reason, kind === 'oversize' ? /committed diff changed.*allowed 1\.\.20/ : /committed diff must contain only src\/a\.js/);
        assert.equal(git(['status', '--porcelain']), '');
        assert.equal(git(['branch', '--list', 'night-shift/fix-*']).trim(), '');
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test('surgeon refuses no change, too many lines and a failed run', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const file = join(dir, 'src/a.js');
    let out = await surgeon({ issue, config, git, runner: fakeRunner(async () => {}), sandbox });
    assert.deepEqual([out.ok, out.reason], [false, 'Tirion changed nothing']);

    const big = fakeRunner(async () => writeFile(file, 'x\n'.repeat(30)));
    out = await surgeon({ issue, config, git, runner: big, sandbox });
    assert.match(out.reason, /allowed 1\.\.20/);

    const failing = { run: async () => { await writeFile(file, 'y\n'); return { exitCode: 1, status: 'failed', stdout: 'not json' }; } };
    out = await surgeon({ issue, config, git, runner: failing, sandbox });
    assert.match(out.reason, /Tirion did not finish \(exit 1, status failed\)/);

    const throwing = { run: async () => { throw new Error('spawn setpriv ENOENT'); } };
    out = await surgeon({ issue, config, git, runner: throwing, sandbox });
    assert.match(out.reason, /Tirion failed to run: spawn setpriv ENOENT/);
    assert.equal(git(['branch', '--list', 'night-shift/fix-*']).trim(), '');
    assert.equal(git(['status', '--porcelain']), '');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const fixA = (dir) => async () => {
  const file = join(dir, 'src/a.js');
  const text = await readFile(file, 'utf8');
  await writeFile(file, text.replace('parseInt(x)', 'Number.parseInt(x)'));
};

test('surgeon reuses a fix a killed run already committed, without calling Tirion', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const first = await surgeon({ issue, config, git, runner: fakeRunner(fixA(dir)), sandbox });
    assert.equal(first.ok, true, first.reason);
    // The crew died before saving its state; the tree is dirty from whatever ran next.
    await writeFile(join(dir, 'src/b.js'), 'dirty\n');
    const runner = fakeRunner(async () => assert.fail('must not call Tirion'));
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.deepEqual(out, {
      ok: true, reused: true, branch: first.branch, commit: first.commit, baseCommit: git(['rev-parse', 'night-shift/staging']).trim(), file: 'src/a.js',
      changedRanges: [[3, 3]], changedRange: [3, 3], linesChanged: 2, tirion: null,
    });
    assert.equal(runner.inputs.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon does not reuse a fix branch that is not exactly one Surgeon commit on staging', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const branch = 'night-shift/fix-23456789';
    const cases = [
      // A commit without the Surgeon marker.
      async () => { await fixA(dir)(); git(['commit', '-qam', 'manual fix']); },
      // Two commits ahead.
      async () => { await fixA(dir)(); git(['commit', '-qam', 'a (Graveyard Shift, written by Tirion)']); await writeFile(join(dir, 'src/a.js'), 'z\n'); git(['commit', '-qam', 'b (Graveyard Shift, written by Tirion)']); },
      // Another file changed.
      async () => { await writeFile(join(dir, 'src/b.js'), 'x\n'); git(['commit', '-qam', 'b (Graveyard Shift, written by Tirion)']); },
      // Too many lines.
      async () => { await writeFile(join(dir, 'src/a.js'), 'x\n'.repeat(30)); git(['commit', '-qam', 'a (Graveyard Shift, written by Tirion)']); },
    ];
    for (const make of cases) {
      git(['checkout', '-q', '-B', branch, 'night-shift/staging']);
      await make();
      const runner = fakeRunner(fixA(dir));
      const out = await surgeon({ issue, config, git, runner, sandbox });
      assert.equal(runner.inputs.length, 1);
      assert.equal(out.ok, true, out.reason);
      assert.equal(out.reused, undefined);
      assert.equal(git(['rev-list', '--count', `night-shift/staging..${branch}`]).trim(), '1');
      git(['checkout', '-q', 'night-shift/staging']);
    }
    // Staging moved on past the fix branch's base.
    git(['checkout', '-q', '-B', branch, 'night-shift/staging']);
    await fixA(dir)();
    git(['commit', '-qam', 'a (Graveyard Shift, written by Tirion)']);
    git(['checkout', '-q', 'night-shift/staging']);
    await writeFile(join(dir, 'src/c.js'), 'c\n');
    git(['add', '.']);
    git(['commit', '-qm', 'staging moved']);
    const runner = fakeRunner(fixA(dir));
    assert.equal((await surgeon({ issue, config, git, runner, sandbox })).reused, undefined);
    assert.equal(runner.inputs.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon resets a dirty tree, a half-done merge and a stale branch, then calls Tirion once', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    // A stale fix branch with an uncommitted Tirion edit and an untracked file: the run was killed mid-Tirion.
    git(['checkout', '-q', '-b', 'night-shift/fix-23456789']);
    await writeFile(join(dir, 'src/a.js'), 'half-written\n');
    await writeFile(join(dir, 'src/leftover.js'), 'x\n');
    const runner = fakeRunner(fixA(dir));
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.equal(out.ok, true, out.reason);
    assert.equal(out.reused, undefined);
    assert.equal(runner.inputs.length, 1);
    assert.deepEqual(out.changedRange, [3, 3]);
    assert.equal(git(['status', '--porcelain']), '');
    assert.equal(git(['log', '-1', '--format=%s', 'night-shift/staging']).trim(), 'init');

    // A merge left in progress on staging (conflict) is aborted first.
    git(['checkout', '-q', 'night-shift/staging']);
    git(['branch', '-D', 'night-shift/fix-23456789']);
    git(['checkout', '-q', '-b', 'other']);
    await writeFile(join(dir, 'src/b.js'), 'other\n');
    git(['commit', '-qam', 'other']);
    git(['checkout', '-q', 'night-shift/staging']);
    await writeFile(join(dir, 'src/b.js'), 'staging\n');
    git(['commit', '-qam', 'staging']);
    assert.throws(() => execFileSync('git', ['merge', 'other'], { cwd: dir, stdio: 'ignore' }));
    const again = fakeRunner(fixA(dir));
    const out2 = await surgeon({ issue, config, git, runner: again, sandbox });
    assert.equal(out2.ok, true, out2.reason);
    assert.equal(again.inputs.length, 1);
    assert.throws(() => git(['rev-parse', '-q', '--verify', 'MERGE_HEAD']));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('defaultGit runs config.gitBin by absolute path in targetDir', async () => {
  assert.equal(loadConfig({}).gitBin, '/usr/bin/git');
  const dir = await mkdtemp(join(tmpdir(), 'gs-git-'));
  try {
    const run = defaultGit({ gitBin: process.execPath, targetDir: dir });
    assert.equal(run(['-e', 'console.log(process.cwd() + "|" + process.argv.length)']).trim(), `${dir}|1`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('changedRange spans the new side of all hunks', () => {
  const diff = '@@ -2 +2 @@\n-a\n+b\n@@ -10,3 +10,4 @@\n@@ -20,2 +21,0 @@\n';
  assert.deepEqual(changedRange(diff), [2, 13]);
  assert.equal(changedRange(''), null);
});

test('surgeon marks infrastructure failures with infra: true', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    // 1. Runner throws exception
    const throwingRunner = {
      async run() {
        throw new Error('Workspace record corrupt or network failed');
      },
    };
    const res1 = await surgeon({ issue, config, git, runner: throwingRunner, sandbox });
    assert.equal(res1.ok, false);
    assert.equal(res1.infra, true);
    assert.match(res1.reason, /Workspace record corrupt/);

    // 2. Tirion returns error status
    const errorStatusRunner = {
      async run() {
        return { stdout: JSON.stringify({ outcome: { status: 'error', reason: 'Provider auth failed' } }), exitCode: 0 };
      },
    };
    const res2 = await surgeon({ issue, config, git, runner: errorStatusRunner, sandbox });
    assert.equal(res2.ok, false);
    assert.equal(res2.infra, true);
    assert.match(res2.reason, /Provider auth failed/);

    // 3. No result JSON output
    const noJsonRunner = {
      async run() {
        return { stdout: 'not json', exitCode: 0 };
      },
    };
    const res3 = await surgeon({ issue, config, git, runner: noJsonRunner, sandbox });
    assert.equal(res3.ok, false);
    assert.equal(res3.infra, true);
    assert.match(res3.reason, /no result JSON/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('tirionProfile wraps Tirion in setpriv --pdeathsig KILL', () => {
  const config = loadConfig({ HOME: '/home/x' });
  const p = tirionProfile(config, '/repo');
  assert.equal(p.id, 'tirion-surgeon');
  assert.equal(p.name, 'Tirion (Surgeon)');
  assert.equal(p.command, 'setpriv');
  assert.deepEqual(p.args, [
    '--pdeathsig', 'KILL', '--', '/home/x/.local/bin/tirion', '--cd', '/repo', '--in-process',
    '--build-base-model', 'claude-opus-5-5', '--access', 'workspace', '--max-model-requests', '25',
    '--format', 'result-json', '--quiet', '--prompt', '-',
  ]);
  assert.deepEqual(p.env, { TIRION_BUILD_PROVIDER_PROFILE: 'claude_code' });
  assert.equal(p.timeoutMs, 300000);
});

test('isProviderLimit identifies provider-limit phrasing without ordinary-number false positives', () => {
  for (const text of [
    'rate limit reached',
    'rate-limited',
    'rate_limit_exceeded',
    'HTTP 429 Too Many Requests',
    'status 429',
    'quota exceeded',
    'You exceeded your current quota',
    'usage limit hit',
    'insufficient_quota',
    'server overloaded',
  ]) assert.equal(isProviderLimit(text), true, text);
  assert.equal(isProviderLimit("You've hit your usage limit. It'll reset at 5:00 PM."), true);
  for (const text of [
    '14,429 tokens',
    '0.00429 completion score',
    '429 passing',
    'sess_4291ab',
    'elapsed 429ms',
    '\"quota\": \"helper works\"',
    'The diagnostic example \'quota exceeded\' is not a provider response',
    'Example: {\"message\":\"too many requests\"}; tests failed',
    'warning: stopped early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `npm test` still fails',
    'syntax error',
  ]) assert.equal(isProviderLimit(text), false, text);
  assert.equal(isProviderLimit(null), false);
});

test('quoted diagnostics are ignored with escapes, while unmatched quotes remain conservative', () => {
  assert.equal(isProviderLimit('first "quota \\"exceeded\\"" then \'too many requests\''), false);
  assert.equal(isProviderLimit('unmatched "quota exceeded'), true);
  assert.equal(isProviderLimit('`rate limit` and "ordinary text"'), false);
});

test('structured HTTP 429 is a provider limit, but 5xx and ordinary failures are not', async () => {
  assert.equal(isProviderLimit({ status: 429, error: 'quota exhausted' }), true);
  assert.equal(isProviderLimit({ status_code: 429, error: 'too many requests' }), true);
  for (const text of ['HTTP 500 server error', 'model transient failure', 'tests failed (exit 1)', 'invalid JSON output', 'timed out']) {
    assert.equal(isProviderLimit(text), false, text);
  }
});

test('surgeon does not treat a 429 in stdout JSON as a provider limit', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const sameConfig = { ...config, tirionFallbackProfile: config.tirionProviderProfile, tirionFallbackModel: config.tirionModel };
    const runner = { inputs: [], async run(input) {
      this.inputs.push(input);
      return {
        status: 'failed',
        exitCode: 1,
        stderr: '',
        stdout: JSON.stringify({ outcome: { status: 'failed', reason: 'check failed' }, details: '14,429 tokens' }),
      };
    } };
    const out = await surgeon({ issue, config: sameConfig, git, runner, sandbox });
    assert.equal(out.providerLimit, false);
    assert.doesNotMatch(out.reason, /no model available/);
    assert.equal(runner.inputs.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon recognizes structured stdout HTTP 429 and preserves redacted evidence', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const sameConfig = { ...config, tirionFallbackProfile: config.tirionProviderProfile, tirionFallbackModel: config.tirionModel };
    const runner = { async run() {
      return {
        status: 'failed', exitCode: 1,
        stderr: '{"status":429,"error":"quota exceeded; Bearer secret-token"}',
        stdout: JSON.stringify({ status: 429, error: { message: 'too many requests' } }),
      };
    } };
    const out = await surgeon({ issue, config: sameConfig, git, runner, sandbox });
    assert.equal(out.providerLimit, true);
    assert.match(out.reason, /no model available/);
    assert.doesNotMatch(JSON.stringify(out), /secret-token/);
    assert.match(out.evidence.diagnostic, /quota exceeded/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon refuses a denied path without calling the runner', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const deniedIssue = { ...issue, file: 'test/a.js' };
    const runner = fakeRunner(async () => assert.fail('runner must not be called'));
    const out = await surgeon({ issue: deniedIssue, config, git, runner, sandbox });
    assert.equal(out.ok, false);
    assert.match(out.reason, /not allowed/);
    assert.equal(runner.inputs.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon retries recovery_exhausted once with focused issue instructions', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    let calls = 0;
    const runner = {
      inputs: [],
      async run(input) {
        this.inputs.push(input);
        calls++;
        if (calls === 1) return { status: 'completed', exitCode: 0, stdout: JSON.stringify({ outcome: { status: 'incomplete', reason: 'recovery_exhausted' } }) };
        await fixA(dir)();
        return { status: 'completed', exitCode: 0, stdout: JSON.stringify({ outcome: { status: 'success' } }) };
      },
    };
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.equal(out.ok, true, out.reason);
    assert.equal(calls, 2);
    assert.match(runner.inputs[1].task, /Focused recovery instruction/);
    assert.match(runner.inputs[1].task, /Repair only javascript:S7773 at src\/a\.js:3/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('shift retry does not replay recovery output and focuses only attempt two', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    let calls = 0;
    const runner = {
      inputs: [],
      async run(input) {
        this.inputs.push(input);
        calls++;
        await fixA(dir)();
        return { status: 'completed', exitCode: 0, stdout: JSON.stringify({ outcome: { status: calls === 1 ? 'incomplete' : 'success', reason: calls === 1 ? 'recovery_exhausted' : undefined } }) };
      },
    };
    const first = await surgeon({ issue, config: { ...config, shiftAttempt: 1 }, git, runner, sandbox });
    assert.equal(first.ok, false);
    assert.equal(first.infra, true);
    assert.equal(calls, 1);
    const second = await surgeon({ issue, config: { ...config, shiftAttempt: 2 }, git, runner, sandbox });
    assert.equal(second.ok, true, second.reason);
    assert.equal(calls, 2);
    assert.match(runner.inputs[1].task, /focused second shift attempt/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('completed response text mentioning recovery_exhausted is not retried', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const runner = fakeRunner(async () => {}, JSON.stringify({ outcome: { status: 'success', reason: 'recovery_exhausted was discussed, but completed' } }));
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.equal(out.ok, false);
    assert.equal(runner.inputs.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon retries once on fallback after provider limit, records provider/model', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const file = join(dir, 'src/a.js');
    let calls = 0;
    const runner = {
      inputs: [],
      async run(input) {
        calls++;
        if (calls === 1) {
          return { status: 'failed', exitCode: 1, stderr: 'rate limit 429', stdout: '' };
        }
        const text = await readFile(file, 'utf8');
        await writeFile(file, text.replace('parseInt(x)', 'Number.parseInt(x)'));
        return { status: 'completed', exitCode: 0, stdout: JSON.stringify({ outcome: { status: 'success' }, usage: { turn: { estimated_usd_micros: 200000 } } }) };
      },
    };
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.equal(out.ok, true);
    assert.equal(calls, 2);
    assert.equal(out.tirion.provider, 'google');
    assert.equal(out.tirion.providerRole, 'fallback');
    assert.equal(out.tirion.model, 'gemini-3.5-flash');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the fallback model starts from clean code, not from the first model\'s half-done edit', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const file = join(dir, 'src/a.js');
    let calls = 0;
    let fallbackSaw = null;
    const runner = {
      async run() {
        calls++;
        const text = await readFile(file, 'utf8');
        if (calls === 1) {
          await writeFile(file, text.replace('const b = 2;', 'const b = 999;'));
          return { status: 'failed', exitCode: 1, stderr: 'rate limit 429', stdout: '' };
        }
        fallbackSaw = text;
        await writeFile(file, text.replace('parseInt(x)', 'Number.parseInt(x)'));
        return { status: 'completed', exitCode: 0, stdout: JSON.stringify({ outcome: { status: 'success' } }) };
      },
    };
    const out = await surgeon({ issue, config, git, runner, sandbox });
    assert.equal(out.ok, true, out.reason);
    assert.doesNotMatch(fallbackSaw, /999/);
    assert.deepEqual(out.changedRanges, [[3, 3]]);
    assert.doesNotMatch(git(['show', `${out.commit}:src/a.js`]), /999/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('identical fallback quota stops with an explicit no model available reason', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const sameConfig = { ...config, tirionFallbackProfile: config.tirionProviderProfile, tirionFallbackModel: config.tirionModel };
    const runner = { inputs: [], async run(input) {
      this.inputs.push(input);
      return { status: 'failed', exitCode: 1, stderr: 'quota exceeded', stdout: '' };
    } };
    const out = await surgeon({ issue, config: sameConfig, git, runner, sandbox });
    assert.equal(out.ok, false);
    assert.equal(out.infra, true);
    assert.match(out.reason, /no model available/);
    assert.match(out.reason, /identical to the main provider/);
    assert.match(out.reason, /evidence: quota exceeded/);
    assert.equal(runner.inputs.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('S7727 pilot guard accepts only the exact callback expansion and rejects bad edits', () => {
  const pilot = { rule: 'javascript:S7727', file: 'lib/utils/under-dash.js' };
  const oldText = 'obj.some(cb);\n';
  assert.deepEqual(validatePilotS7727({ issue: pilot, oldText, newText: 'obj.some((value, index, array) => cb(value, index, array));\n' }), { ok: true });
  assert.deepEqual(validatePilotS7727({ issue: pilot, oldText: 'return obj.map(cb);\n', newText: 'return obj.map((value, index, array) => cb(value, index, array));\n' }), { ok: true });
  for (const newText of [
    'obj.some((value, index, array) => cb(value, array, index));\n',
    'other.some((value, index, array) => cb(value, index, array));\n',
    'obj.some((value, index, array) => cb(value, index));\n',
    'obj.some((value, index, array) => cb(value, index, array));\nconst extra = 1;\n',
  ]) {
    assert.equal(validatePilotS7727({ issue: pilot, oldText, newText }).ok, false);
  }
  assert.deepEqual(validatePilotS7727({ issue, oldText, newText: 'obj.some(cb);\n' }), { ok: true });
});

test('S7727 pilot is fail-closed on file, line, receiver, callback, and preserves CRLF', () => {
  const pilot = { rule: 'javascript:S7727', file: 'lib/utils/under-dash.js', line: 2 };
  const oldText = 'const unchanged = 1;\r\n  return obj.map(cb);\r\n';
  const good = 'const unchanged = 1;\r\n  return obj.map((value, index, array) => cb(value, index, array));\r\n';
  assert.deepEqual(validatePilotS7727({ issue: pilot, oldText, newText: good }), { ok: true });
  assert.equal(validatePilotS7727({ issue: { ...pilot, line: 1 }, oldText, newText: good }).ok, false);
  assert.equal(validatePilotS7727({ issue: { ...pilot, file: 'src/other.js' }, oldText, newText: good }).ok, false);
  assert.equal(validatePilotS7727({ issue: pilot, oldText: 'obj.some(cb);\n', newText: 'items.some((value, index, array) => cb(value, index, array));\n' }).ok, false);
  assert.equal(validatePilotS7727({ issue: pilot, oldText: 'obj.some(cb);\n', newText: 'obj.some((value, index, array) => done(value, index, array));\n' }).ok, false);
});

test('surgeon rejects unsupported S7727 before invoking Tirion', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const runner = fakeRunner(() => { throw new Error('runner must not be called'); });
    const out = await surgeon({ issue: { ...issue, rule: 'javascript:S7727', file: 'src/a.js' }, config, git, runner, sandbox });
    assert.equal(out.ok, false);
    assert.equal(runner.inputs.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildTirionPrompt names the issue and the limits', () => {
  const prompt = buildTirionPrompt(issue);
  for (const part of ['javascript:S7773', 'src/a.js', 'Line: 3', issue.message, 'Do not commit', 'tests', 'dependencies', 'behaviour identical']) {
    assert.ok(prompt.includes(part), part);
  }
});

test('buildTirionPrompt includes the target test command with shell quoting', () => {
  const luxon = buildTirionPrompt(issue, [], '', ['env', 'TZ=America/New_York', 'node_modules/.bin/jest', '--ci']);
  assert.equal((luxon.match(/env TZ=America\/New_York node_modules\/.bin\/jest --ci/g) ?? []).length, 1);

  const command = ['printf', '%s\\n', "space and it's"];
  const prompt = buildTirionPrompt(issue, [], '', command);
  const line = prompt.split('\n').find((part) => part.startsWith('- If you run tests, run exactly this command'));
  const shellLine = line.slice(line.indexOf(': ') + 2);
  assert.equal(execFileSync('sh', ['-c', shellLine], { encoding: 'utf8' }), "space and it's\n");
});

test('buildTirionPrompt is unchanged when no test command is provided', () => {
  assert.equal(buildTirionPrompt(issue), buildTirionPrompt(issue, [], '', []));
});

test('surgeon sends the target test command on the first and repair runs', async () => {
  const { dir, git, config } = await makeRepo();
  try {
    const targetConfig = { ...config, targetTestCommand: Object.freeze(['env', 'TZ=America/New_York', 'node_modules/.bin/jest', '--ci']) };
    const runner = {
      inputs: [],
      calls: 0,
      async run(input) {
        this.inputs.push(input);
        this.calls += 1;
        if (this.calls === 2) await fixA(dir)();
        return this.calls === 1
          ? { status: 'completed', exitCode: 0, stdout: JSON.stringify({ outcome: { status: 'incomplete', reason: 'recovery_exhausted' } }) }
          : { status: 'completed', exitCode: 0, stdout: JSON.stringify({ outcome: { status: 'success' } }) };
      },
    };
    const out = await surgeon({ issue, config: targetConfig, git, runner, sandbox });
    assert.equal(out.ok, true, out.reason);
    assert.equal(runner.inputs.length, 2);
    for (const input of runner.inputs) assert.match(input.task, /env TZ=America\/New_York node_modules\/.bin\/jest --ci/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('surgeon sets local git identity when target repo and environment have none', async () => {
  const { dir, git, config } = await makeRepo();
  const emptyTmpDir = await mkdtemp(join(tmpdir(), 'gs-no-git-id-'));
  try {
    git(['config', '--unset', 'user.email']);
    git(['config', '--unset', 'user.name']);

    const customEnv = { ...process.env, HOME: emptyTmpDir, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    delete customEnv.GIT_AUTHOR_NAME;
    delete customEnv.GIT_AUTHOR_EMAIL;
    delete customEnv.GIT_COMMITTER_NAME;
    delete customEnv.GIT_COMMITTER_EMAIL;

    const gitWrapper = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: customEnv });

    const file = join(dir, 'src/a.js');
    const runner = fakeRunner(async () => {
      const text = await readFile(file, 'utf8');
      await writeFile(file, text.replace('parseInt(x)', 'Number.parseInt(x)'));
    });

    const out = await surgeon({ issue, config, git: gitWrapper, runner, sandbox });
    assert.equal(out.ok, true, out.reason);
    assert.ok(out.commit);
    assert.equal(git(['log', '-1', '--format=%an <%ae>']).trim(), 'Graveyard Shift <night-shift@graveyard-shift.invalid>');
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(emptyTmpDir, { recursive: true, force: true });
  }
});
