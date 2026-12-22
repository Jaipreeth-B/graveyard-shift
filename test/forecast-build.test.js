import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildForecast, forecastTarget, mergeSelectedTargets, runStryker } from '../bin/forecast.js';
import { issueVerdict, retryReason } from '../src/shift/forecast-build.js';
import { prove } from '../src/crew/prover.js';

const mutant = (status, start, end = start, file = 'src/a.js') => ({ status, location: { start: { line: start }, end: { line: end } }, replacement: 'x' });
const report = (mutants, file = 'src/a.js') => ({ files: { [file]: { mutants } } });

const cases = [
  ['no mutant on the issue line', report([mutant('Killed', 4)]), 'impossible'],
  ['uncovered issue line', report([mutant('NoCoverage', 3), mutant('Killed', 4)]), 'weak'],
  ['surviving issue line', report([mutant('Survived', 3), mutant('Killed', 4)]), 'weak'],
  ['low enclosing score', report([mutant('Killed', 3), mutant('Survived', 4), mutant('Killed', 5)]), 'weak'],
  ['timeout counts as killed', report([mutant('Timeout', 3), mutant('Killed', 4)]), 'provable'],
  ['other statuses are ignored', report([mutant('Killed', 3), mutant('CompileError', 4)]), 'provable'],
  ['multi-line mutant starts on issue line', report([mutant('Killed', 3, 5)]), 'provable'],
  ['surviving multi-line mutant is weak', report([mutant('Survived', 3, 5)]), 'weak'],
];

test('forecast issueVerdict follows Prover mutation decisions', () => {
  for (const [name, mutationReport, expected] of cases) {
    const actual = issueVerdict({ report: mutationReport, file: 'src/a.js', line: 3, range: [3, 5], minScore: 0.8 });
    assert.equal(actual.verdict, expected, name);
  }
  const two = report([mutant('Killed', 3), mutant('Killed', 8)]);
  assert.equal(issueVerdict({ report: two, file: 'src/a.js', line: 3, range: [3, 8] }).function.total, 2);
  assert.equal(issueVerdict({ report: report([mutant('Killed', 3)], 'src/b.js'), file: 'src/a.js', line: 3, range: [3, 3] }).verdict, 'impossible');
});

test('retryReason only retries the historical multi-finding refusal', () => {
  const old = { reason: 'issue javascript:S7773 is still present in night-shift/staging', refusedAt: '2026-12-19T23:09:24+05:30' };
  assert.match(retryReason(old), /multi-finding/);
  assert.equal(retryReason({ ...old, refusedAt: '2026-12-19T23:09:25+05:30' }), null);
  assert.equal(retryReason({ ...old, refusedAt: '2027-01-01T00:00:00+05:30' }), null);
  assert.equal(retryReason({ ...old, reason: 'mutation failed' }), null);
});

test('forecastTarget clones, writes the forecast, and cleans up after Stryker failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gs-forecast-e2e-'));
  const targetDir = join(root, 'target');
  try {
    await mkdir(join(targetDir, 'src'), { recursive: true });
    await mkdir(join(targetDir, 'node_modules/.bin'), { recursive: true });
    await writeFile(join(targetDir, 'src/a.js'), 'function a() {\n  return 1;\n}\n');
    await writeFile(join(targetDir, '.gitignore'), 'node_modules/\ndist/\nreports/\ncoverage/\n.stryker-tmp/\n.scannerwork/\n');
    const script = join(targetDir, 'node_modules/.bin/stryker');
    await writeFile(script, '#!/usr/bin/env node\nimport { mkdir, writeFile } from "node:fs/promises";\nif (process.env.FAIL_STRYKER) process.exit(1);\nawait mkdir("reports", { recursive: true });\nawait writeFile("reports/mutation.json", JSON.stringify({ files: { "src/a.js": { mutants: [\n  { status: "Killed", location: { start: { line: 2 }, end: { line: 2 } } },\n  { status: "Killed", location: { start: { line: 1 }, end: { line: 1 } } }\n] } } }));\n');
    await chmod(script, 0o755);
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: targetDir });
    execFileSync('git', ['config', 'user.email', 'forecast@example.test'], { cwd: targetDir });
    execFileSync('git', ['config', 'user.name', 'Forecast Test'], { cwd: targetDir });
    execFileSync('git', ['add', '.'], { cwd: targetDir });
    execFileSync('git', ['commit', '-qm', 'fixture'], { cwd: targetDir });
    execFileSync('git', ['branch', 'staging'], { cwd: targetDir });
    execFileSync('git', ['remote', 'add', 'origin', targetDir], { cwd: targetDir });
    execFileSync('git', ['update-ref', 'refs/remotes/origin/staging', 'staging'], { cwd: targetDir });
    const target = { name: 'fake', dir: targetDir, key: 'fake-project', stagingBranch: 'staging', allowedRules: ['javascript:S7773'], allowedPaths: ['src/'], strykerConfigPath: join(root, 'stryker.json') };
    const config = { runsDir: join(root, 'runs'), minMutationScore: 0.8 };
    const sonarClient = { searchIssues: async () => [{ key: 'ISSUE-1', rule: 'javascript:S7773', file: 'src/a.js', line: 2, status: 'OPEN' }] };
    const before = await readFile(join(targetDir, 'src/a.js'), 'utf8');
    const result = await forecastTarget({ target, config, sonarClient, concurrency: 1 });
    assert.equal(result.issues['ISSUE-1'].verdict, 'provable');
    assert.equal(await readFile(join(targetDir, 'src/a.js'), 'utf8'), before);
    process.env.FAIL_STRYKER = '1';
    await assert.rejects(forecastTarget({ target, config, sonarClient, concurrency: 1 }));
    delete process.env.FAIL_STRYKER;
    assert.equal((await readFile(join(targetDir, 'src/a.js'), 'utf8')), before);
  } finally {
    delete process.env.FAIL_STRYKER;
    await rm(root, { recursive: true, force: true });
  }
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'gs-forecast-review-'));
  const targetDir = join(root, 'target');
  await mkdir(join(targetDir, 'src'), { recursive: true });
  await writeFile(join(targetDir, 'src/a.js'), 'function a() {\n  return 1;\n}\n');
  await writeFile(join(targetDir, '.gitignore'), 'node_modules/\ndist/\nreports/\ncoverage/\n.stryker-tmp/\n.scannerwork/\n');
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: targetDir });
  execFileSync('git', ['config', 'user.email', 'forecast@example.test'], { cwd: targetDir });
  execFileSync('git', ['config', 'user.name', 'Forecast Test'], { cwd: targetDir });
  execFileSync('git', ['add', '.'], { cwd: targetDir });
  execFileSync('git', ['commit', '-qm', 'fixture'], { cwd: targetDir });
  execFileSync('git', ['branch', 'staging'], { cwd: targetDir });
  execFileSync('git', ['remote', 'add', 'origin', targetDir], { cwd: targetDir });
  execFileSync('git', ['update-ref', 'refs/remotes/origin/staging', 'staging'], { cwd: targetDir });
  return { root, targetDir, target: { name: 'fake', dir: targetDir, key: 'fake-project', stagingBranch: 'staging', allowedRules: ['javascript:S7773'], allowedPaths: ['src/'], strykerConfigPath: join(root, 'stryker.json') }, config: { runsDir: join(root, 'runs'), minMutationScore: 0.8 } };
}

async function runCase({ discovered, lineReport, fullReport, issues = [{ key: 'I1', rule: 'javascript:S7773', file: 'src/a.js', line: 2, status: 'OPEN' }] }) {
  const f = await fixture();
  const calls = [];
  try {
    const result = await forecastTarget({ ...f, sonarClient: { searchIssues: async () => issues }, concurrency: 1,
      discoverMutantsImpl: async () => new Map([['src/a.js', discovered === null ? null : discovered.map((m) => m.start ? m : { start: m.location.start.line, end: m.location.end.line })]]),
      runStrykerImpl: async (_copy, _config, mutate) => { calls.push(mutate); return { report: mutate.includes(':2-2') ? lineReport : fullReport }; },
    });
    return { ...result, calls };
  } finally { await rm(f.root, { recursive: true, force: true }); }
}

function killedReport(count = 1, status = 'Killed') {
  return report(Array.from({ length: count }, (_, i) => mutant(status, i === 0 ? 2 : 1)));
}

function scoreReport(killed, total = 100) {
  return report([...Array.from({ length: killed }, (_, i) => mutant('Killed', i === 0 ? 2 : 1)), ...Array.from({ length: total - killed }, () => mutant('Survived', 1))]);
}

test('an issue that passes the line run is judged on its full range', async () => {
  const line = report([mutant('Killed', 2)]);
  assert.equal((await runCase({ discovered: [mutant('Killed', 2), mutant('Killed', 1)], lineReport: line, fullReport: report([mutant('Killed', 2), mutant('Killed', 1)]) })).issues.I1.verdict, 'provable');
  assert.equal((await runCase({ discovered: [mutant('Killed', 2), ...Array.from({ length: 99 }, () => mutant('Survived', 1))], lineReport: line, fullReport: scoreReport(79) })).issues.I1.verdict, 'weak');
});

test('a survivor in the line run is weak and is not run again', async () => {
  const out = await runCase({ discovered: [mutant('Survived', 2)], lineReport: report([mutant('Survived', 2)]), fullReport: report([mutant('Killed', 2)]) });
  assert.equal(out.issues.I1.verdict, 'weak');
  assert.equal(out.calls.length, 1);
});

test('a mutant that starts on the line and ends later is not impossible', async () => {
  const out = await runCase({ discovered: [mutant('Killed', 2, 3)], lineReport: report([]), fullReport: report([mutant('Killed', 2, 3)]) });
  assert.equal(out.issues.I1.verdict, 'provable');
  assert.equal(out.calls.length, 1);
});

test('a surviving multi-line mutant makes the issue weak', async () => {
  const out = await runCase({ discovered: [mutant('Survived', 2, 3)], lineReport: report([]), fullReport: report([mutant('Survived', 2, 3)]) });
  assert.equal(out.issues.I1.verdict, 'weak');
});

test('no mutant on the line is impossible without running Stryker', async () => {
  const out = await runCase({ discovered: [], lineReport: report([mutant('Killed', 2)]), fullReport: report([mutant('Killed', 2)]) });
  assert.equal(out.issues.I1.verdict, 'impossible');
  assert.equal(out.calls.length, 0);
});

test('when the instrumenter fails the file goes straight to the full run', async () => {
  const out = await runCase({ discovered: null, lineReport: report([]), fullReport: report([mutant('Killed', 2)]) });
  assert.equal(out.issues.I1.verdict, 'provable');
  assert.equal(out.calls.length, 1);
  assert.ok(!out.calls[0].endsWith(':2-2'));
});

test('a full run without the expected mutant leaves the issue out', async () => {
  const out = await runCase({ discovered: [mutant('Killed', 2, 3)], lineReport: report([]), fullReport: report([]) });
  assert.equal('I1' in out.issues, false);
});

test('an issue line whose mutants all crash the tests is impossible', async () => {
  const crashing = report([mutant('RuntimeError', 2), mutant('CompileError', 2), mutant('Killed', 1)]);
  const out = await runCase({ discovered: [mutant('Killed', 2), mutant('Killed', 2)], lineReport: crashing, fullReport: crashing });
  assert.equal(out.issues.I1.verdict, 'impossible');
  assert.equal(out.issues.I1.reason, 'every planted bug on the issue line crashes the tests, so none can be scored');
  assert.equal(out.issues.I1.changedLine.total, 0);
});

test('a crashing mutant next to a killed one does not make the line impossible', async () => {
  const mixed = report([mutant('RuntimeError', 2), mutant('Killed', 2), mutant('Killed', 1)]);
  const out = await runCase({ discovered: [mutant('Killed', 2), mutant('Killed', 2)], lineReport: mixed, fullReport: mixed });
  assert.equal(out.issues.I1.verdict, 'provable');
});

test('a mutant missing from the report still leaves the issue unknown', async () => {
  const line = report([mutant('RuntimeError', 2), mutant('CompileError', 2)]);
  const missingOne = await runCase({ discovered: [mutant('Killed', 2), mutant('Killed', 2)], lineReport: line, fullReport: report([mutant('RuntimeError', 2)]) });
  const missingBoth = await runCase({ discovered: [mutant('Killed', 2), mutant('Killed', 2)], lineReport: line, fullReport: report([mutant('Killed', 1)]) });
  assert.equal('I1' in missingOne.issues, false);
  assert.equal('I1' in missingBoth.issues, false);
});

test('the Prover also refuses a line whose mutants all crash', async () => {
  const actual = await realProveMutation(report([mutant('RuntimeError', 2), mutant('Killed', 1)]));
  assert.equal(actual.failedAt, 'mutation');
});

test('two issues on one line are sent once and both judged', async () => {
  const issues = [{ key: 'I1', rule: 'javascript:S7773', file: 'src/a.js', line: 2, status: 'OPEN' }, { key: 'I2', rule: 'javascript:S7773', file: 'src/a.js', line: 2, status: 'OPEN' }];
  const out = await runCase({ issues, discovered: [mutant('Killed', 2)], lineReport: report([mutant('Killed', 2)]), fullReport: report([mutant('Killed', 2)]) });
  assert.equal(out.calls[0].split(',').length, 1);
  assert.equal(out.issues.I1.verdict, 'provable');
  assert.equal(out.issues.I2.verdict, 'provable');
});

async function realProveMutation(reportValue) {
  const f = await fixture();
  const fix = { branch: 'night-shift/fix-abc', commit: 'abc', baseCommit: 'base', file: 'src/a.js', changedRange: [2, 2], changedRanges: [[2, 2]], linesChanged: 1 };
  const issue = { key: 'I1', rule: 'javascript:S7773', file: 'src/a.js', line: 2, message: 'x' };
  const config = { ...f.config, targetDir: f.targetDir, targetTestCommand: ['test'], strykerConfigPath: 'stryker.json', maxChangedLines: 20, maxMutateLines: 200, minMutationScore: 0.8, stagingBranch: 'staging', targetProjectKey: 'p', confirmOnStaging: false, pushStaging: false, commandTimeoutMs: 10000 };
  const exec = async (cmd, args) => {
    if (cmd === 'node_modules/.bin/stryker') {
      await mkdir(join(f.targetDir, 'reports'), { recursive: true });
      await writeFile(join(f.targetDir, 'reports/mutation.json'), JSON.stringify(reportValue));
    }
    if (cmd === 'git' && args[0] === 'diff' && args[1] === '--name-only') return { code: 0, stdout: 'src/a.js\n', stderr: '', seconds: 0 };
    if (cmd === 'git' && args[0] === 'diff' && args[1] === '--numstat') return { code: 0, stdout: '1\t0\n', stderr: '', seconds: 0 };
    if (cmd === 'git' && args[0] === 'diff') return { code: 0, stdout: '@@ -2 +2 @@\n', stderr: '', seconds: 0 };
    if (cmd === 'git' && args[0] === 'rev-parse' && args[1] === 'abc^') return { code: 0, stdout: 'base\n', stderr: '', seconds: 0 };
    if (cmd === 'git' && args[0] === 'rev-parse') return { code: 0, stdout: 'abc\n', stderr: '', seconds: 0 };
    if (cmd === 'git') return { code: 0, stdout: '', stderr: '', seconds: 0 };
    return { code: 0, stdout: '1 passing\n', stderr: '', seconds: 0 };
  };
  try { return await prove({ fix, issue, config, exec, token: 'token', sonarClient: {}, scan: async () => ({ ok: false, exitCode: 1, ceTaskId: null, seconds: 0 }), now: () => new Date('2026-12-18T02:00:00Z') }); }
  finally { await rm(f.root, { recursive: true, force: true }); }
}

test('the verdict agrees with the real prove()', async () => {
  const cases = [[report([mutant('Killed', 2), mutant('Killed', 1)]), true], [report([mutant('Survived', 2), mutant('Killed', 1)]), false], [report([mutant('NoCoverage', 2), mutant('Killed', 1)]), false], [scoreReport(79), false], [scoreReport(80), true], [report([mutant('Timeout', 2), mutant('Killed', 1)]), true], [report([mutant('Killed', 2), mutant('CompileError', 1)]), true]];
  for (const [value, expected] of cases) {
    const forecast = issueVerdict({ report: value, file: 'src/a.js', line: 2, range: [1, 3], minScore: 0.8 }).verdict === 'provable';
    const actual = await realProveMutation(value);
    assert.equal(forecast, expected);
    assert.equal(actual.failedAt !== 'mutation', expected);
  }
});

test('--target keeps the other targets with their own measuredAt', () => {
  const output = mergeSelectedTargets({ targets: { a: { measuredAt: 'old-a' }, b: { measuredAt: 'old-b' } } }, { targets: { a: { measuredAt: 'new-a' } } }, ['a']);
  assert.deepEqual(output.targets, { a: { measuredAt: 'new-a' }, b: { measuredAt: 'old-b' } });
});

test('unknown --target is an error', async () => {
  await assert.rejects(buildForecast({ config: { runsDir: join(tmpdir(), 'no-runs'), minMutationScore: 0.8 }, targets: [{ name: 'known' }], selectedTargets: ['missing'] }), /unknown target/);
});

test('Stryker output above 1 MB does not fail the run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gs-forecast-output-'));
  try {
    await mkdir(join(root, 'node_modules/.bin'), { recursive: true });
    await writeFile(join(root, 'node_modules/.bin/stryker'), '#!/usr/bin/env node\nimport { mkdir, writeFile } from "node:fs/promises"; console.log("x".repeat(2_000_000)); await mkdir("reports", { recursive: true }); await writeFile("reports/mutation.json", JSON.stringify({ files: {} }));\n');
    execFileSync('chmod', ['+x', join(root, 'node_modules/.bin/stryker')]);
    const result = await runStryker(root, 'config.json', 'src/a.js:1-1', 1);
    assert.deepEqual(result.report, { files: {} });
    assert.ok(result.result.stdout.length > 1_000_000);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('node_modules is a real copy, the target checkout is untouched and the copy is deleted, also after a failure', async () => {
  const f = await fixture();
  try {
    await mkdir(join(f.targetDir, 'node_modules'), { recursive: true });
    await writeFile(join(f.targetDir, 'node_modules/marker'), 'marker');
    let seen;
    const options = { sonarClient: { searchIssues: async () => [{ key: 'I1', rule: 'javascript:S7773', file: 'src/a.js', line: 2, status: 'OPEN' }] }, discoverMutantsImpl: async (copy) => { seen = copy; const info = await stat(join(copy, 'node_modules')); assert.equal(info.isDirectory(), true); return new Map([['src/a.js', [{ start: 2, end: 2 }]]]); }, runStrykerImpl: async () => { throw new Error('boom'); } };
    await assert.rejects(forecastTarget({ ...f, ...options }));
    assert.equal(await readFile(join(f.targetDir, 'src/a.js'), 'utf8'), 'function a() {\n  return 1;\n}\n');
    await assert.rejects(stat(seen));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('ignored build files are present in the copy', async () => {
  const f = await fixture();
  try {
    await mkdir(join(f.targetDir, 'dist'), { recursive: true });
    await writeFile(join(f.targetDir, 'dist/generated.js'), 'built');
    let copy;
    const out = await forecastTarget({ ...f, sonarClient: { searchIssues: async () => [{ key: 'I1', rule: 'javascript:S7773', file: 'src/a.js', line: 2, status: 'OPEN' }] }, discoverMutantsImpl: async (candidate) => { copy = candidate; assert.equal(await readFile(join(candidate, 'dist/generated.js'), 'utf8'), 'built'); return new Map([['src/a.js', []]]); }, runStrykerImpl: async () => { throw new Error('must not run'); } });
    assert.equal(out.issues.I1.verdict, 'impossible');
    await assert.rejects(stat(copy));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('old reports and .stryker-tmp are not carried over', async () => {
  const f = await fixture();
  try {
    await mkdir(join(f.targetDir, '.stryker-tmp'), { recursive: true });
    await mkdir(join(f.targetDir, 'reports'), { recursive: true });
    await writeFile(join(f.targetDir, '.stryker-tmp/old'), 'old');
    await writeFile(join(f.targetDir, 'reports/mutation.json'), 'old');
    const out = await forecastTarget({ ...f, sonarClient: { searchIssues: async () => [{ key: 'I1', rule: 'javascript:S7773', file: 'src/a.js', line: 2, status: 'OPEN' }] }, discoverMutantsImpl: async (candidate) => { await assert.rejects(stat(join(candidate, '.stryker-tmp/old'))); await assert.rejects(stat(join(candidate, 'reports/mutation.json'))); return new Map([['src/a.js', []]]); }, runStrykerImpl: async () => { throw new Error('must not run'); } });
    assert.equal(out.issues.I1.verdict, 'impossible');
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('a dirty target checkout is refused', async () => {
  const f = await fixture();
  try { await writeFile(join(f.targetDir, 'src/a.js'), 'dirty\n'); await assert.rejects(forecastTarget({ ...f, sonarClient: { searchIssues: async () => [] } }), /target checkout is dirty/); }
  finally { await rm(f.root, { recursive: true, force: true }); }
});

test('a failing target is left out, the others are written, exit code 1', async () => {
  const config = { runsDir: join(tmpdir(), 'gs-forecast-runs'), minMutationScore: 0.8 };
  const targets = [{ name: 'good' }, { name: 'bad' }];
  const out = await buildForecast({ config, targets, selectedTargets: null, forecastTargetImpl: async ({ target }) => { if (target.name === 'bad') throw new Error('failed'); return { measuredAt: 'm', sourceRevision: 's', issues: {}, seconds: 0 }; } });
  assert.equal(out.failed, true);
  assert.deepEqual(Object.keys(out.output.targets), ['good']);
});
