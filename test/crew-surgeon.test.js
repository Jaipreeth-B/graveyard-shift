import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { buildTirionPrompt, changedRange, defaultGit, surgeon, tirionProfile } from '../src/crew/surgeon.js';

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

function fakeRunner(edit, stdout = '') {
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
    assert.deepEqual(out.tirion, { status: 'success', usd: 0.125, seconds: 4.2 });
    assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD']).trim(), out.branch);
    assert.equal(git(['rev-parse', 'HEAD']).trim(), out.commit);
    assert.equal(
      git(['log', '-1', '--format=%s']).trim(),
      'fix(javascript:S7773): Prefer `Number.parseInt` over `parseInt`. [src/a.js:3] (Graveyard Shift, written by Tirion)',
    );
    assert.equal(git(['status', '--porcelain']), '');
    const [input] = runner.inputs;
    assert.equal(input.task, buildTirionPrompt(issue));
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

test('surgeon refuses no change, too many lines, a failed run and a dirty tree', async () => {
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

    await writeFile(file, 'dirty\n');
    out = await surgeon({ issue, config, git, runner: fakeRunner(async () => assert.fail('must not run')), sandbox });
    assert.deepEqual(out, { ok: false, reason: 'working tree is not clean' });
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
  assert.deepEqual(changedRange(diff), [2, 21]);
  assert.equal(changedRange(''), null);
});

test('tirionProfile wraps Tirion in setpriv --pdeathsig KILL', () => {
  const config = loadConfig({ HOME: '/home/x' });
  const p = tirionProfile(config, '/repo');
  assert.equal(p.id, 'tirion-surgeon');
  assert.equal(p.name, 'Tirion (Surgeon)');
  assert.equal(p.command, 'setpriv');
  assert.deepEqual(p.args, [
    '--pdeathsig', 'KILL', '--', '/home/x/.local/bin/tirion', '--cd', '/repo', '--in-process',
    '--build-base-model', 'claude-opus-5-5', '--access', 'workspace', '--max-model-requests', '15',
    '--format', 'result-json', '--quiet', '--prompt', '-',
  ]);
  assert.deepEqual(p.env, { TIRION_BUILD_PROVIDER_PROFILE: 'claude_code' });
  assert.equal(p.timeoutMs, 300000);
});

test('buildTirionPrompt names the issue and the limits', () => {
  const prompt = buildTirionPrompt(issue);
  for (const part of ['javascript:S7773', 'src/a.js', 'Line: 3', issue.message, 'Do not commit', 'tests', 'dependencies', 'behaviour identical']) {
    assert.ok(prompt.includes(part), part);
  }
});
