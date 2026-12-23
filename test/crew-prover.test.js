import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import {
  checkIssueGone, enclosingBlock, findNewIssues, isInfraReason, isIssueGone, issueKey, land, mutateRange, passingCount, prove, pullRequestKey, redact, spawnExec, summarizeChangedLineMutants, summarizeMutationReport,
} from '../src/crew/prover.js';

const TOKEN = 'squ_secret_token_123';
const issue = {
  key: 'AZissue-0001', rule: 'javascript:S7773', file: 'src/lib/isInt.js', line: 10,
  message: 'Prefer `Number.parseInt` over `parseInt`.', hash: 'h-target', tags: ['convention'],
};
const fix = {
  ok: true, branch: 'night-shift/fix-ssue0001', commit: 'abc1234', baseCommit: 'base1234', file: 'src/lib/isInt.js',
  changedRanges: [[2, 2]], changedRange: [2, 2], linesChanged: 2,
  commitIdentity: { commit: 'abc1234', baseCommit: 'base1234', branch: 'night-shift/fix-ssue0001' },
};

const mutant = (status, line = 2, replacement = '"x"') => ({
  id: String(Math.random()), mutatorName: 'StringLiteral', replacement, status,
  location: { start: { line, column: 1 }, end: { line, column: 5 } },
});
const report = (mutants) => ({ schemaVersion: '1.0', thresholds: { high: 80, low: 60 }, files: { 'src/lib/isInt.js': { language: 'javascript', source: '', mutants } } });

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'gs-prover-'));
  const config = loadConfig({ HOME: '/home/x', TARGET_DIR: dir });
  return { dir, config };
}

function fakeExec(dir, { testCode = 0, mutants = [], writeReport = true, strykerStderr = '', strykerCode = 0, dirtyProof = false, dirtyAfterMutation = false, movedProof = false, strykerRuns = null } = {}) {
  const calls = [];
  const exec = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    if (cmd === 'git') {
      const joined = args.join(' ');
      if (args[0] === 'rev-parse' && args[1] === 'abc1234^') return { code: 0, stdout: 'base1234\n', stderr: '', seconds: 0 };
      if (args[0] === 'rev-parse' && args[1] === 'HEAD' && movedProof) return { code: 0, stdout: 'moved\n', stderr: '', seconds: 0 };
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'abc1234\n', stderr: '', seconds: 0 };
      if (args[0] === 'status') return { code: 0, stdout: dirtyProof || (dirtyAfterMutation && calls.some((c) => c.cmd === 'node_modules/.bin/stryker')) ? ' M src/lib/isInt.js\n' : '', stderr: '', seconds: 0 };
      if (args[0] === 'diff' && args[1] === '--name-only') return { code: 0, stdout: 'src/lib/isInt.js\n', stderr: '', seconds: 0 };
      if (args[0] === 'diff' && args[1] === '--numstat') return { code: 0, stdout: '1\t1\n', stderr: '', seconds: 0 };
      if (args[0] === 'diff') return { code: 0, stdout: '@@ -2 +2 @@\n', stderr: '', seconds: 0 };
      return { code: 0, stdout: '', stderr: '', seconds: 0 };
    }
    if (cmd === 'node_modules/.bin/stryker') {
      const run = strykerRuns?.[calls.filter((c) => c.cmd === 'node_modules/.bin/stryker').length - 1] ?? {};
      if (run.writeReport ?? writeReport) {
        await mkdir(join(dir, 'reports'), { recursive: true });
        await writeFile(join(dir, 'reports/mutation.json'), run.reportText ?? JSON.stringify(report(run.mutants ?? mutants)));
      }
      return { code: run.code ?? strykerCode, stdout: run.stdout ?? 'done', stderr: run.stderr ?? strykerStderr, seconds: run.seconds ?? 12.5 };
    }
    return { code: testCode, stdout: testCode ? '1 failing' : '  412 passing (3s)\n', stderr: '', seconds: 3.1 };
  };
  return { exec, calls };
}

// `gate` answers pull-request gate queries; a fix branch has no new-code baseline, so its gate is NONE.
function fakeSonar({
  fixIssues = [], stagingIssues = [issue], gate = { status: 'OK', failedConditions: [] },
  branchGate = { status: 'NONE', failedConditions: [] }, ceStatus = 'SUCCESS', ceTask = {},
} = {}) {
  const calls = [];
  const status = typeof ceStatus === 'function' ? ceStatus : () => ceStatus;
  const task = typeof ceTask === 'function' ? ceTask : () => ceTask;
  const client = {
    calls,
    async waitForCeTask(id) { calls.push(['waitForCeTask', id]); return { id, status: status(id), ...task(id) }; },
    async searchIssues(q) { calls.push(['searchIssues', q]); return q.branch === fix.branch ? fixIssues : stagingIssues; },
    async qualityGate(q) { calls.push(['qualityGate', q]); return q.pullRequest || (q.analysisId != null && gate.analysisId != null) ? gate : branchGate; },
    async addComment(key, text) { calls.push(['addComment', key, text]); return {}; },
    async setTags(key, tags) { calls.push(['setTags', key, tags]); return {}; },
    async deleteBranch(q) { calls.push(['deleteBranch', q]); return {}; },
  };
  return client;
}

function fakeScan(
  result = { ok: true, exitCode: 0, ceTaskId: 'ce-1', seconds: 40 },
  prResult = { ok: true, exitCode: 0, ceTaskId: 'ce-pr', seconds: 35 },
) {
  const calls = [];
  const branch = { ok: true, exitCode: 0, ceTaskId: 'ce-1', seconds: 40, ...result };
  const pullRequestScan = { ok: true, exitCode: 0, ceTaskId: 'ce-pr', seconds: 35, ...prResult };
  const scan = async (opts) => { calls.push(opts); return opts.pullRequest ? pullRequestScan : branch; };
  return { scan, calls };
}

let tick = 0;
const now = () => new Date(Date.UTC(2026, 11, 18, 2, 0, tick++));

const killedAll = [mutant('Killed'), mutant('Killed'), mutant('Timeout'), mutant('Killed'), mutant('Killed')];

async function run(opts = {}) {
  const { dir, config: baseConfig } = await setup();
  const config = opts.config ? { ...baseConfig, ...opts.config } : baseConfig;
  try {
    const ex = fakeExec(dir, opts.exec);
    const sonarClient = fakeSonar(opts.sonar);
    const sc = fakeScan(opts.scan, opts.prScan);
    const verdict = await prove({ fix, issue, config, sonarClient, scan: sc.scan, exec: ex.exec, now, token: TOKEN });
    return { verdict, calls: ex.calls, sonarClient, scanCalls: sc.calls, config };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('failing tests stop at failedAt "tests"', async () => {
  const { verdict, calls } = await run({ exec: { testCode: 1 } });
  assert.equal(verdict.proven, false);
  assert.equal(verdict.failedAt, 'tests');
  assert.match(verdict.reason, /tests failed/);
  assert.equal(verdict.evidence.mutation, null);
  assert.deepEqual(calls[0].args, ['checkout', fix.branch]);
  assert.ok(calls.every((c) => c.cmd !== 'node_modules/.bin/stryker'));
});

test('proof checkout refuses a dirty or moved proof branch before running gates', async () => {
  for (const exec of [{ dirtyProof: true }, { movedProof: true }]) {
    const { verdict } = await run({ exec });
    assert.equal(verdict.proven, false);
    assert.equal(verdict.failedAt, 'git');
    assert.match(verdict.reason, /proof checkout is not clean|proof commit is stale or moved/);
    assert.equal(verdict.evidence.tests, null);
  }
});

test('tracked edits introduced during proof fail closed before a successful verdict', async () => {
  const { verdict } = await run({ exec: { mutants: killedAll, dirtyAfterMutation: true } });
  assert.equal(verdict.proven, false);
  assert.equal(verdict.failedAt, 'git');
  assert.equal(verdict.reason, 'proof checkout became dirty during proof');
});

test('zero mutants is refused: no proof we do not have', async () => {
  const { verdict } = await run({ exec: { mutants: [mutant('CompileError'), mutant('Ignored')] } });
  assert.equal(verdict.proven, false);
  assert.equal(verdict.failedAt, 'mutation');
  assert.equal(verdict.reason, 'no mutants on the changed lines');
  assert.equal(verdict.evidence.mutation.note, 'nothing to mutate');
  assert.equal(verdict.evidence.mutation.total, 0);
});

test('missing mutation report fails at mutation', async () => {
  const { verdict } = await run({ exec: { writeReport: false } });
  assert.equal(verdict.failedAt, 'mutation');
  assert.match(verdict.reason, /no readable report/);
});

test('Stryker retries an unreadable report once with single concurrency and fresh evidence', async () => {
  const { verdict, calls } = await run({
    exec: { strykerRuns: [
      { writeReport: false, code: 1, stderr: 'first failure\nuseful diagnostic' },
      { writeReport: false, code: 1, stderr: 'second failure' },
    ] },
  });
  assert.equal(verdict.failedAt, 'mutation');
  assert.match(verdict.reason, /no readable report twice/);
  assert.match(verdict.reason, /first attempt: first failure/);
  const runs = calls.filter((c) => c.cmd === 'node_modules/.bin/stryker');
  assert.equal(runs.length, 2);
  assert.deepEqual(runs[1].args.slice(-2), ['--concurrency', '1']);
  assert.equal(verdict.evidence.mutation.attempts, 2);
});

test('shift prover uses one Stryker attempt and serializes the focused retry', async () => {
  const { verdict, calls } = await run({ config: { shiftAttempt: 2 }, exec: { writeReport: false, strykerCode: 1, strykerStderr: 'ConfigError: bad option' } });
  assert.equal(verdict.failedAt, 'mutation');
  assert.equal(verdict.evidence.mutation.attempts, 1);
  const runs = calls.filter((c) => c.cmd === 'node_modules/.bin/stryker');
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].args.slice(-2), ['--concurrency', '1']);
});

test('runMutation records true kills separately from mutation timeouts', async () => {
  const { verdict } = await run({ exec: { mutants: [mutant('Killed'), mutant('Timeout'), mutant('Killed')] } });
  assert.equal(verdict.evidence.mutation.killed, 3);
  assert.equal(verdict.evidence.mutation.testKills, 2);
  assert.equal(verdict.evidence.mutation.timeouts, 1);
});

test('Stryker non-zero exit with stderr and no report includes stderr detail in verdict reason', async () => {
  const { verdict } = await run({
    exec: { writeReport: false, strykerCode: 1, strykerStderr: 'ConfigError: bad option' },
  });
  assert.equal(verdict.failedAt, 'mutation');
  assert.match(verdict.reason, /no readable report/);
  assert.ok(verdict.reason.includes('ConfigError: bad option'));
});

test('score below threshold fails at mutation, with survivors', async () => {
  const mutants = [mutant('Killed', 2), mutant('Survived', 1, '""'), mutant('NoCoverage', 5), mutant('Killed', 3)];
  const { verdict, calls, scanCalls, config } = await run({ exec: { mutants } });
  assert.equal(verdict.failedAt, 'mutation');
  assert.match(verdict.reason, /0\.50 below 0\.8/);
  const m = verdict.evidence.mutation;
  assert.deepEqual([m.killed, m.survived, m.noCoverage, m.total, m.score], [2, 1, 1, 4, 0.5]);
  assert.deepEqual(m.survivors, [{ file: 'src/lib/isInt.js', line: 1, replacement: '""' }]);
  const stryker = calls.find((c) => c.cmd === 'node_modules/.bin/stryker');
  assert.deepEqual(stryker.args, ['run', config.strykerConfigPath, '--mutate', 'src/lib/isInt.js:1-4']);
  assert.equal(m.mutate, 'src/lib/isInt.js:1-4');
  assert.equal(m.scope, 'changed-lines');
  assert.equal(stryker.opts.cwd, config.targetDir);
  assert.equal(scanCalls.length, 0);
});

test('target issue still present fails at sonar', async () => {
  const { verdict } = await run({ exec: { mutants: killedAll }, sonar: { fixIssues: [{ ...issue, key: 'other', line: 12 }] } });
  assert.equal(verdict.failedAt, 'sonar');
  assert.match(verdict.reason, /still present/);
  assert.equal(verdict.evidence.sonar.issueGone, false);
});

test('a new issue fails at sonar', async () => {
  const added = { key: 'n1', rule: 'javascript:S1481', file: 'src/lib/isInt.js', line: 3, message: 'Unused', hash: 'h-new' };
  const { verdict } = await run({ exec: { mutants: killedAll }, sonar: { fixIssues: [added] } });
  assert.equal(verdict.failedAt, 'sonar');
  assert.match(verdict.reason, /1 new issue/);
  assert.deepEqual(verdict.evidence.sonar.newIssues, [{ rule: 'javascript:S1481', file: 'src/lib/isInt.js', line: 3, message: 'Unused' }]);
});

test('a failed quality gate fails at sonar', async () => {
  const { verdict } = await run({
    exec: { mutants: killedAll },
    sonar: { gate: { status: 'ERROR', failedConditions: ['new_coverage=10'] } },
  });
  assert.equal(verdict.failedAt, 'sonar');
  assert.equal(verdict.reason, 'quality gate ERROR: new_coverage=10');
  assert.equal(verdict.evidence.sonar.pullRequestScan.gate, 'ERROR');
  assert.equal(verdict.evidence.sonar.branchScan.gate, 'NONE');
});

test('a NONE pull-request gate is not a pass', async () => {
  const { verdict } = await run({ exec: { mutants: killedAll }, sonar: { gate: { status: 'NONE' }, branchGate: { status: 'OK' } } });
  assert.equal(verdict.failedAt, 'sonar');
  assert.equal(verdict.reason, 'quality gate NONE');
});

test('issue still present stops before the pull-request scan', async () => {
  const { verdict, scanCalls } = await run({ exec: { mutants: killedAll }, sonar: { fixIssues: [issue] } });
  assert.equal(verdict.failedAt, 'sonar');
  assert.equal(scanCalls.length, 1);
  assert.equal(verdict.evidence.sonar.pullRequestScan, null);
});

test('a failed pull-request scan or analysis fails at sonar', async () => {
  const a = await run({ exec: { mutants: killedAll }, prScan: { ok: false, exitCode: 3, ceTaskId: null, seconds: 2, logTail: 'PR boom' } });
  assert.equal(a.verdict.failedAt, 'sonar');
  assert.equal(a.verdict.reason, 'SonarQube pull-request scan failed (exit 3)');
  assert.equal(a.verdict.evidence.sonar.logTail, 'PR boom');
  assert.equal(a.verdict.evidence.sonar.issueGone, true);
  assert.deepEqual(a.verdict.evidence.sonar.pullRequestScan, { key: 'ssue0001', seconds: 2, ceTaskId: null, gate: null });
  const b = await run({ exec: { mutants: killedAll }, sonar: { ceStatus: (id) => (id === 'ce-pr' ? 'CANCELED' : 'SUCCESS') } });
  assert.equal(b.verdict.reason, 'SonarQube pull-request analysis CANCELED');
});

test('pullRequestKey takes the fix branch suffix', () => {
  assert.equal(pullRequestKey('night-shift/fix-uWy1M4ME'), 'uWy1M4ME');
  assert.equal(pullRequestKey('feature/other'), 'other');
});

test('a failed scan and a failed CE task fail at sonar', async () => {
  const a = await run({ exec: { mutants: killedAll }, scan: { ok: false, exitCode: 2, ceTaskId: null, seconds: 1 } });
  assert.equal(a.verdict.failedAt, 'sonar');
  assert.equal(a.verdict.reason, 'SonarQube branch scan failed (exit 2)');
  const b = await run({ exec: { mutants: killedAll }, sonar: { ceStatus: 'FAILED' } });
  assert.equal(b.verdict.reason, 'SonarQube branch analysis FAILED');
});

test('crashes are reported without the token', async () => {
  const { dir, config } = await setup();
  try {
    const ex = fakeExec(dir, { mutants: killedAll });
    const scan = async () => { throw new Error(`boom ${TOKEN}`); };
    const v = await prove({ fix, issue, config, sonarClient: fakeSonar(), scan, exec: ex.exec, now, token: TOKEN });
    assert.equal(v.failedAt, 'sonar');
    assert.ok(!v.reason.includes(TOKEN));
    assert.match(v.reason, /boom \*\*\*/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('all good is proven', async () => {
  const { verdict, scanCalls, sonarClient, config } = await run({ exec: { mutants: killedAll } });
  assert.equal(verdict.proven, true, verdict.reason);
  assert.equal(verdict.failedAt, null);
  assert.equal(verdict.evidence.tests.passing, 412);
  assert.equal(verdict.evidence.tests.seconds, 3.1);
  assert.equal(verdict.evidence.mutation.score, 1);
  assert.equal(verdict.evidence.sonar.gate, 'OK');
  assert.equal(verdict.evidence.sonar.gateSource, 'pullRequest ssue0001');
  assert.deepEqual(verdict.evidence.sonar.branchScan, { seconds: 40, ceTaskId: 'ce-1', gate: 'NONE' });
  assert.deepEqual(verdict.evidence.sonar.pullRequestScan, { key: 'ssue0001', seconds: 35, ceTaskId: 'ce-pr', gate: 'OK' });
  assert.ok(verdict.startedAt < verdict.finishedAt);
  const common = {
    cwd: config.targetDir, host: config.sonarHost, organization: config.sonarOrg,
    projectKey: config.targetProjectKey, token: TOKEN, timeoutMs: config.commandTimeoutMs,
    sources: 'src', tests: 'test',
  };
  assert.equal(scanCalls.length, 2);
  assert.deepEqual(scanCalls[0], { ...common, branch: fix.branch });
  assert.deepEqual(scanCalls[1], {
    ...common, pullRequest: { key: 'ssue0001', branch: fix.branch, base: config.stagingBranch },
  });
  assert.deepEqual(sonarClient.calls.filter((c) => c[0] === 'waitForCeTask'), [['waitForCeTask', 'ce-1'], ['waitForCeTask', 'ce-pr']]);
  const gates = sonarClient.calls.filter((c) => c[0] === 'qualityGate').map((c) => c[1]);
  assert.deepEqual(gates, [
    { projectKey: config.targetProjectKey, branch: fix.branch },
    { projectKey: config.targetProjectKey, pullRequest: 'ssue0001' },
  ]);
  assert.ok(!JSON.stringify(verdict).includes(TOKEN));
});

test('quality gate analysis mismatch, task project mismatch, missing analysis, and task ID mismatch fail closed', async () => {
  const cases = [
    {
      sonar: { gate: { status: 'OK', analysisId: 'wrong-analysis' }, ceTask: (id) => ({ analysisId: id === 'ce-pr' ? 'right-analysis' : 'branch-analysis' }) },
      scan: { reportTask: {} },
      match: /quality gate analysis wrong-analysis does not match CE analysis right-analysis/,
    },
    {
      sonar: { ceTask: { componentKey: 'wrong-project', analysisId: 'analysis' } },
      scan: { reportTask: {} },
      match: /project wrong-project does not match/,
    },
    {
      sonar: { ceTask: {} },
      scan: { reportTask: {} },
      match: /missing CE analysis ID/,
    },
    {
      sonar: { ceTask: (id) => ({ id: `${id}-other`, analysisId: 'analysis' }) },
      scan: { reportTask: {} },
      match: /task .* does not match/,
    },
  ];
  for (const c of cases) {
    const { verdict } = await run({ exec: { mutants: killedAll }, sonar: c.sonar, scan: c.scan });
    assert.equal(verdict.failedAt, 'sonar');
    assert.match(verdict.reason, c.match);
  }
});

test('runSonar passes custom sonarSources and sonarTests from config', async () => {
  const { scanCalls } = await run({
    config: { sonarSources: 'lib', sonarTests: 'spec' },
    exec: { mutants: killedAll },
  });
  assert.equal(scanCalls[0].sources, 'lib');
  assert.equal(scanCalls[0].tests, 'spec');
});

test('multiset issue matching: isIssueGone and findNewIssues', () => {
  const target = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 143, message: 'Prefer Number.parseInt over parseInt' };
  const n1 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 146, message: 'Prefer Number.parseInt over parseInt' };
  const n2 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 147, message: 'Prefer Number.parseInt over parseInt' };
  const stagingIssues = [target, n1, n2];

  // 1) Three identical-message issues on nearby lines where one is fixed -> gone, no new issues
  const fixOneFixed = [n1, n2];
  assert.equal(isIssueGone(target, fixOneFixed, stagingIssues), true);
  assert.deepEqual(findNewIssues(fixOneFixed, stagingIssues, target), []);

  // 2) None fixed -> not gone
  const fixNoneFixed = [target, n1, n2];
  assert.equal(isIssueGone(target, fixNoneFixed, stagingIssues), false);

  // 3) One fixed but a new duplicate added elsewhere in the file -> not gone (count unchanged)
  const n3 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 200, message: 'Prefer Number.parseInt over parseInt' };
  const fixOneFixedOneAdded = [n1, n2, n3];
  assert.equal(isIssueGone(target, fixOneFixedOneAdded, stagingIssues), false);

  // 4) A genuinely new different issue -> new issue detected
  const newIssue = { rule: 'javascript:S1234', file: 'src/lib/isTaxID.js', line: 50, message: 'New distinct issue' };
  const fixWithNewIssue = [n1, n2, newIssue];
  assert.equal(isIssueGone(target, fixWithNewIssue, stagingIssues), true);
  assert.deepEqual(findNewIssues(fixWithNewIssue, stagingIssues, target), [newIssue]);

  // (a) B3 exactly: staging has 1 issue (with hash h1), fix branch has 1 issue with the same rule/file/message but hash h2 -> NOT gone
  const b3Target = { rule: 'javascript:S7773', file: 'src/parse.js', line: 10, message: 'Prefer Number.parseInt over parseInt', hash: 'h1' };
  const b3Staging = [{ rule: 'javascript:S7773', file: 'src/parse.js', line: 10, message: 'Prefer Number.parseInt over parseInt', hash: 'h1' }];
  const b3FixBranch = [{ rule: 'javascript:S7773', file: 'src/parse.js', line: 10, message: 'Prefer Number.parseInt over parseInt', hash: 'h2' }];
  assert.equal(isIssueGone(b3Target, b3FixBranch, b3Staging), false);

  // (b) fix-27 case: target without hash, 3 identical-message issues on staging, one fixed on fix branch -> gone
  const mcpTargetNoHash = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 560, message: 'Prefer Number.parseInt over parseInt' };
  const stagingHashed1 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 143, message: 'Prefer Number.parseInt over parseInt', hash: 'hash-1' };
  const stagingHashed2 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 146, message: 'Prefer Number.parseInt over parseInt', hash: 'hash-2' };
  const stagingHashed3 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', line: 560, message: 'Prefer Number.parseInt over parseInt', hash: 'hash-3' };
  const fixBranchHashed = [stagingHashed1, stagingHashed2];
  const stagingBranchHashed = [stagingHashed1, stagingHashed2, stagingHashed3];
  assert.equal(isIssueGone(mcpTargetNoHash, fixBranchHashed, stagingBranchHashed), true);
  assert.deepEqual(findNewIssues(fixBranchHashed, stagingBranchHashed, mcpTargetNoHash), []);

  // (c) two identical lines with the same hash, one fixed -> gone
  const hashedIssue1 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', message: 'Prefer Number.parseInt over parseInt', hash: 'same-hash-123' };
  const hashedIssue2 = { rule: 'javascript:S7773', file: 'src/lib/isTaxID.js', message: 'Prefer Number.parseInt over parseInt', hash: 'same-hash-123' };
  const stagingWithTwoHashed = [hashedIssue1, hashedIssue2];
  const fixWithOneHashedFixed = [hashedIssue2];
  assert.equal(isIssueGone(hashedIssue1, fixWithOneHashedFixed, stagingWithTwoHashed), true);

  // (d) a genuinely new issue elsewhere -> counted as new
  // (covered by step 4 above using newIssue)
});

test('checkIssueGone rules for same-line multi-issues and line ranges', () => {
  const target = { rule: 'javascript:S7773', file: 'src/bbox.mjs', line: 30, message: 'Prefer Number.isNaN' };
  const fixSample = { file: 'src/bbox.mjs', changedRange: [30, 30] };

  // 1) one removed (proven)
  const staging1 = [target];
  const fix1 = [];
  const res1 = checkIssueGone(target, fix1, staging1, fixSample);
  assert.equal(res1.ok, true);
  assert.equal(res1.removedCount, 1);

  // 2) four removed on the same changed line (proven, removedCount 4)
  const staging4 = [target, target, target, target];
  const fix4 = [];
  const res4 = checkIssueGone(target, fix4, staging4, fixSample);
  assert.equal(res4.ok, true);
  assert.equal(res4.removedCount, 4);

  // 3) one removed elsewhere outside the changed lines (refused)
  const target3 = { rule: 'javascript:S7773', file: 'src/bbox.mjs', line: 30, message: 'Prefer Number.isNaN' };
  const issueOutside = { rule: 'javascript:S7773', file: 'src/bbox.mjs', line: 100, message: 'Prefer Number.isNaN' };
  const stagingOutside = [target3, issueOutside];
  const fixOutside = [target3];
  const resOutside = checkIssueGone(target3, fixOutside, stagingOutside, fixSample);
  assert.equal(resOutside.ok, false);
  assert.equal(resOutside.removedCount, 0);

  // 4) none removed (refused)
  const stagingNone = [target];
  const fixNone = [target];
  const resNone = checkIssueGone(target, fixNone, stagingNone, fixSample);
  assert.equal(resNone.ok, false);
  assert.equal(resNone.removedCount, 0);
});

test('checkIssueGone refuses a fix that closed a neighbouring finding instead of the picked one', () => {
  // Real case: 2026-12-22T2200-shift/fix-109 was asked for line 364 and edited line 365.
  const at = (line) => ({ rule: 'javascript:S7773', file: 'latlon-spherical.js', line, message: 'Prefer `Number.isNaN` over `isNaN`.' });
  const staging = [at(364), at(365), at(366)];
  const neighbour = checkIssueGone(at(364), [at(364), at(366)], staging, { file: 'latlon-spherical.js', changedRange: [365, 365] });
  assert.deepEqual(neighbour, { ok: false, removedCount: 0 });
  // Closing the picked finding together with its neighbour is still fine.
  const both = checkIssueGone(at(364), [at(366)], staging, { file: 'latlon-spherical.js', changedRange: [364, 365] });
  assert.deepEqual(both, { ok: true, removedCount: 2 });
});

test('isInfraReason identifies infrastructure failures vs genuine refusals', () => {
  assert.equal(isInfraReason('SonarQube branch scan failed (exit 1)'), true);
  assert.equal(isInfraReason('SonarQube pull-request scan failed (exit 2)'), true);
  assert.equal(isInfraReason('SonarQube branch analysis FAILED'), true);
  assert.equal(isInfraReason('SonarQube pull-request analysis CANCELED'), true);
  assert.equal(isInfraReason('tests step crashed: Error: out of memory'), true);
  assert.equal(isInfraReason('Stryker produced no readable report (exit 1)'), true);
  assert.equal(isInfraReason('timed out after 120 s'), true);
  assert.equal(isInfraReason('Stryker timed out'), true);

  assert.equal(isInfraReason('mutation score 0.50 below 0.8 (2/4 killed)'), false);
  assert.equal(isInfraReason('issue javascript:S7773 is still present in src/lib/isTaxID.js'), false);
  assert.equal(isInfraReason('fix introduced 1 new issue(s)'), false);
  assert.equal(isInfraReason('quality gate ERROR: 1 condition failed'), false);
  assert.equal(isInfraReason('tests failed (exit 1)'), false);
});

test('land skips SonarQube comments/tags and landing on infra errors', async () => {
  const { dir, config } = await setup();
  const sonarClient = {
    calls: [],
    async addComment() { this.calls.push(['addComment']); },
    async setTags() { this.calls.push(['setTags']); },
    async deleteBranch() { this.calls.push(['deleteBranch']); },
  };
  const git = async () => '';
  const infraVerdict = { proven: false, failedAt: 'sonar', reason: 'SonarQube branch scan failed (exit 1)', evidence: {}, infra: true };
  const res = await land({ verdict: infraVerdict, fix, issue, config, sonarClient, git });
  assert.equal(res.landed, false);
  assert.equal(sonarClient.calls.filter((c) => c[0] === 'addComment' || c[0] === 'setTags').length, 0);
  await rm(dir, { recursive: true, force: true });
});

test('summarizeMutationReport parses a sample mutation.json', () => {
  const sample = JSON.parse(`{
    "schemaVersion": "1.0", "thresholds": { "high": 80, "low": 60 },
    "files": {
      "src/lib/isInt.js": { "language": "javascript", "source": "x", "mutants": [
        { "id": "1", "mutatorName": "ConditionalExpression", "replacement": "true", "status": "Killed",
          "location": { "start": { "line": 5, "column": 3 }, "end": { "line": 5, "column": 9 } } },
        { "id": "2", "mutatorName": "EqualityOperator", "replacement": "a <= b", "status": "Survived",
          "location": { "start": { "line": 6, "column": 3 }, "end": { "line": 6, "column": 9 } } },
        { "id": "3", "mutatorName": "BlockStatement", "status": "Timeout",
          "location": { "start": { "line": 7, "column": 1 }, "end": { "line": 9, "column": 2 } } },
        { "id": "4", "mutatorName": "StringLiteral", "replacement": "\\"\\"", "status": "NoCoverage",
          "location": { "start": { "line": 8, "column": 1 }, "end": { "line": 8, "column": 4 } } },
        { "id": "5", "mutatorName": "StringLiteral", "status": "CompileError",
          "location": { "start": { "line": 8, "column": 1 }, "end": { "line": 8, "column": 4 } } }
      ] }
    }
  }`);
  assert.deepEqual(summarizeMutationReport(sample), {
    killed: 2, survived: 1, noCoverage: 1, total: 4, score: 0.5,
    survivors: [{ file: 'src/lib/isInt.js', line: 6, replacement: 'a <= b' }],
  });
  assert.equal(summarizeMutationReport({}).score, null);
  const many = summarizeMutationReport(report(Array.from({ length: 8 }, () => mutant('Survived'))));
  assert.equal(many.survivors.length, 5);
});

test('summarizeMutationReport and summarizeChangedLineMutants handle command-runner-style reports (Killed, Survived, Timeout only, no NoCoverage)', () => {
  const sample = {
    schemaVersion: '1.0',
    files: {
      'src/math.js': {
        mutants: [
          { id: '1', status: 'Killed', location: { start: { line: 10, column: 1 } } },
          { id: '2', status: 'Timeout', location: { start: { line: 12, column: 1 } } },
          { id: '3', status: 'Survived', location: { start: { line: 15, column: 1 } }, mutatorName: 'BinaryOperator' },
        ],
      },
    },
  };
  const summary = summarizeMutationReport(sample);
  assert.deepEqual(summary, {
    killed: 2,
    survived: 1,
    noCoverage: 0,
    total: 3,
    score: 2 / 3,
    survivors: [{ file: 'src/math.js', line: 15, replacement: 'BinaryOperator' }],
  });

  const fix = { file: 'src/math.js', changedRange: [10, 14] };
  const cl = summarizeChangedLineMutants(sample, fix);
  assert.deepEqual(cl, {
    killed: 2,
    survived: 0,
    noCoverage: 0,
    total: 2,
  });
});

test('mutateRange widens by 2 lines and never starts below 1', () => {
  assert.deepEqual(mutateRange([10, 12]), [8, 14]);
  assert.deepEqual(mutateRange([1, 1]), [1, 3]);
});

test('passingCount matches the old /(\\d+)\\s+passing/ regex', () => {
  const old = (t) => { const m = /(\d+)\s+passing/.exec(t); return m ? Number(m[1]) : null; };
  const samples = [
    '  412 passing (3s)\n', '1 failing', '', 'passing', '5passing', ' 7 passing', '12\t\n passing',
    'x passing 3 passing', 'a9  passing', '0 passing', '3 \u00a0passing', 'passing 4 passing 5 passing',
    'v1.2 3 passing', '99 pass passing', '8 passing\n9 passing', `${' '.repeat(5000)}passing`,
  ];
  for (const s of samples) assert.equal(passingCount(s), old(s), JSON.stringify(s.slice(0, 40)));
  assert.equal(passingCount('  412 passing (3s)\n'), 412);
  assert.equal(passingCount('nothing here'), null);
});

test('redact and spawnExec', async () => {
  assert.equal(redact(`x${TOKEN}${TOKEN}y ${TOKEN}`, TOKEN), 'x******y ***');
  assert.equal(redact(`a ${TOKEN} b`, TOKEN), 'a *** b');
  assert.equal(redact('plain'), 'plain');
  const ok = await spawnExec(process.execPath, ['-e', 'console.log("3 passing"); console.error("e")']);
  assert.equal(ok.code, 0);
  assert.match(ok.stdout, /3 passing/);
  assert.match(ok.stderr, /e/);
  assert.equal(typeof ok.seconds, 'number');
  const missing = await spawnExec('/nonexistent/graveyard-binary', []);
  assert.notEqual(missing.code, 0);
});

test('spawnExec timeout kills a sleeping child and returns 124', async () => {
  const r = await spawnExec(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeoutMs: 100 });
  assert.equal(r.code, 124);
  assert.match(r.stderr, /timed out after 0 s/);
});

// ---- land() ----

// `contains` lists the refs (e.g. 'night-shift/staging', 'origin/night-shift/staging') that already hold the fix commit.
function fakeGit({ failOn, contains = [] } = {}) {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    if (failOn && args.join(' ').startsWith(failOn.prefix)) throw new Error(failOn.message);
    if (args[0] === 'merge-base') {
      if (!contains.includes(args[3])) throw new Error('git merge-base failed (exit 1)');
      return '';
    }
    if (args[0] === 'rev-parse' && args[1] === 'refs/heads/night-shift/fix-ssue0001') return 'abc1234\n';
    if (args[0] === 'rev-parse' && args[1] === 'abc1234^') return 'base1234\n';
    if (args[0] === 'rev-parse' && args[1] === 'night-shift/staging') return contains.includes('night-shift/staging') ? 'abc1234\n' : 'base1234\n';
    if (args[0] === 'diff' && args[1] === '--name-only') return 'src/lib/isInt.js\n';
    if (args[0] === 'diff' && args[1] === '--numstat') return '1\t1\n';
    if (args[0] === 'diff') return '@@ -2 +2 @@\n';
    return args[0] === 'rev-parse' ? 'def5678\n' : '';
  };
  return { git, calls };
}

const provenVerdict = {
  proven: true, failedAt: null, reason: 'ok',
  commitIdentity: { commit: fix.commit, baseCommit: fix.baseCommit, branch: fix.branch },
  evidence: {
    tests: { passing: 412 },
    mutation: { killed: 9, total: 10, score: 0.9 },
    sonar: { gate: 'OK', stagingIssues: [issue] },
  },
};

test('land merges ff-only, pushes, and writes the receipt and tag when proven', async () => {
  const { config } = await setup();
  const g = fakeGit();
  const sonarClient = fakeSonar({ stagingIssues: [] });
  const sc = fakeScan();
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git, scan: sc.scan, token: TOKEN });
  const { stagingConfirm, ...rest } = out;
  assert.deepEqual(rest, { landed: true, stagingCommit: 'def5678', skipped: { merge: false, push: false, receipt: false } });
  assert.deepEqual({ ...stagingConfirm, seconds: 0 }, { scanned: true, issueClosed: true, seconds: 0 });
  assert.equal(typeof stagingConfirm.seconds, 'number');
  assert.equal(sc.calls.length, 1);
  assert.equal(sc.calls[0].branch, config.stagingBranch);
  assert.equal(sc.calls[0].token, TOKEN);
  assert.equal(sc.calls[0].pullRequest, undefined);
  assert.ok(sonarClient.calls.some((c) => c[0] === 'waitForCeTask' && c[1] === 'ce-1'));
  assert.ok(sonarClient.calls.some((c) => c[0] === 'searchIssues' && c[1].branch === config.stagingBranch));
  // The receipt is written after the confirmation.
  const order = sonarClient.calls.map((c) => c[0]);
  assert.ok(order.indexOf('searchIssues') < order.indexOf('addComment'));
  assert.deepEqual(g.calls, [
    `checkout ${config.stagingBranch}`,
    `rev-parse ${fix.commit}^`,
    `diff --name-only ${fix.baseCommit} ${fix.commit}`,
    `diff --numstat ${fix.baseCommit} ${fix.commit} -- ${fix.file}`,
    `diff -U0 ${fix.baseCommit} ${fix.commit} -- ${fix.file}`,
    `rev-parse refs/heads/${fix.branch}`,
    `merge-base --is-ancestor ${fix.commit} ${config.stagingBranch}`,
    `rev-parse ${config.stagingBranch}`,
    `merge --ff-only ${fix.commit}`,
    `merge-base --is-ancestor ${fix.commit} origin/${config.stagingBranch}`,
    `push origin ${config.stagingBranch}`,
    'rev-parse HEAD',
    `branch -D ${fix.branch}`,
  ]);
  const comment = sonarClient.calls.find((c) => c[0] === 'addComment');
  assert.equal(comment[1], issue.key);
  assert.match(comment[2], /^Graveyard Shift receipt:/);
  assert.match(comment[2], /commit abc1234/);
  assert.match(comment[2], /412 passing/);
  assert.match(comment[2], /killed 9\/10 \(score 90%\)/);
  assert.match(comment[2], /gate OK; confirmed closed on staging\./);
  assert.match(comment[2], /Written by Tirion, proven by Graveyard Shift/);
  assert.ok(!comment[2].includes(TOKEN));
  assert.deepEqual(sonarClient.calls.find((c) => c[0] === 'setTags'), ['setTags', issue.key, ['convention', 'graveyard-shift-fixed']]);
  assert.deepEqual(sonarClient.calls.at(-1), ['deleteBranch', { projectKey: config.targetProjectKey, branch: fix.branch }]);
});

test('land refuses a proven verdict with a wrong commit identity before merge or push', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const g = fakeGit();
  const verdict = { ...provenVerdict, commitIdentity: { ...provenVerdict.commitIdentity, commit: 'different' } };
  const out = await land({ verdict, fix, issue, config, sonarClient: fakeSonar(), git: g.git });
  assert.equal(out.landed, false);
  assert.match(out.stagingConfirm.reason, /not landed/);
  assert.ok(!g.calls.some((c) => c.startsWith('merge ') || c.startsWith('push ')));
});

test('land refuses a stale fix branch even when the verdict identity matches', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const g = fakeGit();
  const original = g.git;
  const stale = (args) => args[0] === 'rev-parse' && args[1] === `refs/heads/${fix.branch}` ? 'moved\n' : original(args);
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient: fakeSonar(), git: stale });
  assert.equal(out.landed, false);
  assert.ok(!g.calls.some((c) => c.startsWith('merge ') || c.startsWith('push ')));
});

test('land recovers an already-landed commit after its fix branch was removed', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const g = fakeGit({ contains: [config.stagingBranch] });
  const original = g.git;
  const missingBranch = (args) => args[0] === 'rev-parse' && args[1] === `refs/heads/${fix.branch}`
    ? (() => { throw new Error('fatal: ambiguous argument: ref not found'); })()
    : original(args);
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient: fakeSonar({ stagingIssues: [] }), git: missingBranch, scan: fakeScan().scan });
  assert.equal(out.landed, true);
  assert.equal(out.skipped.merge, true);
  assert.ok(!g.calls.some((c) => c.startsWith('merge ')));
});

test('land does not push when pushStaging is off', async () => {
  const config = loadConfig({ HOME: '/home/x', PUSH_STAGING: '0' });
  const g = fakeGit();
  await land({ verdict: provenVerdict, fix, issue, config, sonarClient: fakeSonar(), git: g.git, scan: fakeScan().scan });
  assert.ok(!g.calls.some((c) => c.startsWith('push')));
});

test('land writes the refusal comment when not proven, and ignores not-found cleanup', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const g = fakeGit({ failOn: { prefix: 'branch -D', message: `error: branch '${fix.branch}' not found.` } });
  const sonarClient = fakeSonar();
  sonarClient.deleteBranch = async () => { throw new Error('SonarQube POST /api/project_branches/delete failed: HTTP 404: x'); };
  const verdict = { proven: false, failedAt: 'mutation', reason: 'no mutants on the changed lines', evidence: {} };
  const out = await land({ verdict, fix, issue: { ...issue, tags: undefined }, config, sonarClient, git: g.git });
  assert.deepEqual(out, {
    landed: false, stagingCommit: 'def5678', skipped: { merge: null, push: null, receipt: false },
    stagingConfirm: { scanned: false, issueClosed: null, seconds: 0, reason: 'not landed' },
  });
  assert.ok(!g.calls.some((c) => c.startsWith('merge') || c.startsWith('push')));
  assert.deepEqual(sonarClient.calls.find((c) => c[0] === 'addComment'), [
    'addComment', issue.key, 'Graveyard Shift refused to merge a fix: mutation — no mutants on the changed lines',
  ]);
  assert.deepEqual(sonarClient.calls.find((c) => c[0] === 'setTags'), ['setTags', issue.key, ['graveyard-shift-refused']]);
});

test('land refuses when the ff-only merge fails, and redacts errors', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const g = fakeGit({ failOn: { prefix: 'merge', message: 'Not possible to fast-forward' } });
  const sonarClient = fakeSonar();
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git });
  assert.equal(out.landed, false);
  assert.match(sonarClient.calls.find((c) => c[0] === 'addComment')[2], /refused to merge a fix: merge — fast-forward/);

  sonarClient.addComment = async () => { throw new Error(`HTTP 500 ${TOKEN}`); };
  const receiptFailure = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: fakeGit().git, scan: fakeScan().scan, token: TOKEN });
  assert.equal(receiptFailure.landed, true);
  assert.equal(receiptFailure.receipt.written, false);
  assert.doesNotMatch(receiptFailure.receipt.reason, /secret-token/);
});

test('land says why a proven fix could not be landed', async () => {
  const { config } = await setup();
  const g = fakeGit();
  const moved = (args) => (args[0] === 'rev-parse' && args[1] === 'night-shift/staging' ? 'moved999\n' : g.git(args));
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient: fakeSonar(), git: moved });
  assert.equal(out.landed, false);
  assert.equal(out.refusal, `merge — staging moved from captured baseline ${fix.baseCommit}`);
});

test('land after a crash skips the merge, push and receipt that were already done', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const staging = config.stagingBranch;
  const g = fakeGit({ contains: [staging, `origin/${staging}`] });
  const sonarClient = fakeSonar();
  sonarClient.getIssue = async (key, branch) => {
    sonarClient.calls.push(['getIssue', key, branch]);
    return { key, status: 'CLOSED', tags: ['convention', 'graveyard-shift-fixed'] };
  };
  const sc = fakeScan();
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git, scan: sc.scan });
  assert.deepEqual(out, {
    landed: true, stagingCommit: 'def5678', skipped: { merge: true, push: true, receipt: true },
    stagingConfirm: { scanned: false, issueClosed: null, seconds: 0, reason: 'receipt already written' },
  });
  assert.equal(sc.calls.length, 0);
  assert.ok(!g.calls.some((c) => c.startsWith('merge --ff-only') || c.startsWith('push')));
  assert.deepEqual(sonarClient.calls.find((c) => c[0] === 'getIssue'), ['getIssue', issue.key, staging]);
  assert.ok(!sonarClient.calls.some((c) => c[0] === 'addComment' || c[0] === 'setTags'));
  assert.ok(g.calls.includes(`branch -D ${fix.branch}`));
});

test('land after a crash does only the parts still missing', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const staging = config.stagingBranch;
  const g = fakeGit({ contains: [staging] });
  const sonarClient = fakeSonar();
  sonarClient.getIssue = async (key) => ({ key, status: 'OPEN', tags: ['convention', 'new-tag'] });
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git, scan: fakeScan().scan });
  assert.deepEqual(out.skipped, { merge: true, push: false, receipt: false });
  assert.ok(!g.calls.some((c) => c.startsWith('merge --ff-only')));
  assert.ok(g.calls.includes(`push origin ${staging}`));
  assert.match(sonarClient.calls.find((c) => c[0] === 'addComment')[2], /^Graveyard Shift receipt:/);
  assert.deepEqual(sonarClient.calls.find((c) => c[0] === 'setTags'), ['setTags', issue.key, ['convention', 'new-tag', 'graveyard-shift-fixed']]);

  // A refusal already tagged is not written twice; an unreadable issue falls back to writing the receipt.
  const verdict = { proven: false, failedAt: 'tests', reason: 'tests failed (exit 1)', evidence: {} };
  const refusedSonar = fakeSonar();
  refusedSonar.getIssue = async (key) => ({ key, status: 'OPEN', tags: ['graveyard-shift-refused'] });
  const refused = await land({ verdict, fix, issue, config, sonarClient: refusedSonar, git: fakeGit().git });
  assert.equal(refused.skipped.receipt, true);
  assert.ok(!refusedSonar.calls.some((c) => c[0] === 'addComment'));

  const brokenSonar = fakeSonar();
  brokenSonar.getIssue = async () => { throw new Error('HTTP 502'); };
  const written = await land({ verdict, fix, issue, config, sonarClient: brokenSonar, git: fakeGit().git });
  assert.equal(written.skipped.receipt, false);
  assert.ok(brokenSonar.calls.some((c) => c[0] === 'addComment'));

  const missingSonar = fakeSonar();
  missingSonar.getIssue = async () => null;
  await land({ verdict, fix, issue, config, sonarClient: missingSonar, git: fakeGit().git });
  assert.deepEqual(missingSonar.calls.find((c) => c[0] === 'setTags'), ['setTags', issue.key, ['convention', 'graveyard-shift-refused']]);
});

test('land defaults git to exec and throws on git failure', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    if (args[0] === 'rev-parse') return { code: 0, stdout: 'aaa\n', stderr: '' };
    if (args[0] === 'branch') return { code: 1, stdout: '', stderr: "error: branch 'x' not found." };
    return { code: 0, stdout: '', stderr: '' };
  };
  const verdict = { proven: false, failedAt: 'tests', reason: 'tests failed (exit 1)', evidence: {} };
  const out = await land({ verdict, fix, issue, config, sonarClient: fakeSonar(), exec });
  assert.deepEqual(out, {
    landed: false, stagingCommit: 'aaa', skipped: { merge: null, push: null, receipt: false },
    stagingConfirm: { scanned: false, issueClosed: null, seconds: 0, reason: 'not landed' },
  });
  assert.equal(calls[0], `git checkout ${config.stagingBranch}`);
});

// ---- staging confirmation ----

const receiptOf = (sonarClient) => sonarClient.calls.find((c) => c[0] === 'addComment')[2];

test('land records an issue still open on staging, without "confirmed" in the receipt', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const sonarClient = fakeSonar(); // staging still has the issue
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: fakeGit().git, scan: fakeScan().scan, token: TOKEN });
  assert.equal(out.landed, true);
  assert.equal(out.stagingConfirm.scanned, true);
  assert.equal(out.stagingConfirm.issueClosed, false);
  assert.equal(out.stagingConfirm.reason, `issue ${issue.rule} is still open on ${config.stagingBranch}`);
  assert.doesNotMatch(receiptOf(sonarClient), /confirmed closed on staging/);
  assert.match(receiptOf(sonarClient), /gate OK\./);
});

test('a failed staging scan or CE task does not undo the landing', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const failed = fakeSonar({ stagingIssues: [] });
  const out = await land({
    verdict: provenVerdict, fix, issue, config, sonarClient: failed, git: fakeGit().git, token: TOKEN,
    scan: fakeScan({ ok: false, exitCode: 3, ceTaskId: null, seconds: 5 }).scan,
  });
  assert.equal(out.landed, true);
  assert.deepEqual({ ...out.stagingConfirm, seconds: 0 }, {
    scanned: false, issueClosed: null, seconds: 0, reason: 'SonarQube staging scan failed (exit 3)',
  });
  assert.doesNotMatch(receiptOf(failed), /confirmed/);
  assert.ok(failed.calls.some((c) => c[0] === 'setTags'));

  const ceFailed = fakeSonar({ stagingIssues: [], ceStatus: 'FAILED' });
  const out2 = await land({ verdict: provenVerdict, fix, issue, config, sonarClient: ceFailed, git: fakeGit().git, scan: fakeScan().scan, token: TOKEN });
  assert.equal(out2.landed, true);
  assert.equal(out2.stagingConfirm.reason, 'SonarQube staging analysis FAILED');
  assert.ok(!ceFailed.calls.some((c) => c[0] === 'searchIssues'));
});

test('land confirms closed when 3 identical-message issues on staging before and 2 after', async () => {
  const { config } = await setup();
  const sameIssue1 = { ...issue, key: 'k1' };
  const sameIssue2 = { ...issue, key: 'k2' };
  const sameIssue3 = { ...issue, key: 'k3' };

  const sonarClient = fakeSonar();
  sonarClient.searchIssues = async () => [sameIssue2, sameIssue3];

  const verdictWith3 = {
    ...provenVerdict,
    evidence: {
      ...provenVerdict.evidence,
      sonar: { gate: 'OK', stagingIssues: [sameIssue1, sameIssue2, sameIssue3] },
    },
  };

  const out = await land({ verdict: verdictWith3, fix, issue, config, sonarClient, git: fakeGit().git, scan: fakeScan().scan, token: TOKEN });
  assert.equal(out.landed, true);
  assert.equal(out.stagingConfirm.scanned, true);
  assert.equal(out.stagingConfirm.issueClosed, true);
  assert.match(receiptOf(sonarClient), /confirmed closed on staging/);
});

test('land confirms closed when one fix closed two findings on neighbouring changed lines', async () => {
  const { config } = await setup();
  // Real case: 2026-12-22T2200-shift/fix-87 closed lines 348 and 349, but staging was reported as "still open".
  const picked = { ...issue, line: 2 };
  const neighbour = { ...issue, key: 'neighbour', line: 3 };
  const far = { ...issue, key: 'far', line: 90 };
  const twoLines = { ...fix, changedRanges: [[2, 3]], changedRange: [2, 3] };
  const verdict = { ...provenVerdict, evidence: { ...provenVerdict.evidence, sonar: { ...provenVerdict.evidence.sonar, stagingIssues: [picked, neighbour, far] } } };
  const g = fakeGit();
  const git = (args) => (args[0] === 'diff' && args[1] === '-U0' ? '@@ -2,2 +2,2 @@\n' : g.git(args));
  const out = await land({
    verdict, fix: twoLines, issue: picked, config, sonarClient: fakeSonar({ stagingIssues: [far] }), scan: fakeScan().scan, git, token: TOKEN,
  });
  assert.equal(out.landed, true);
  assert.equal(out.stagingConfirm.issueClosed, true);
});

test('a crashed staging confirmation is recorded, redacted, and keeps the landing', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const sonarClient = fakeSonar();
  const scan = async () => { throw new Error(`scanner died with ${TOKEN}`); };
  const g = fakeGit();
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git, scan, token: TOKEN });
  assert.equal(out.landed, true);
  assert.equal(out.stagingConfirm.scanned, false);
  assert.equal(out.stagingConfirm.issueClosed, null);
  assert.equal(out.stagingConfirm.reason, 'staging confirmation crashed: scanner died with ***');
  assert.ok(sonarClient.calls.some((c) => c[0] === 'addComment'));
  assert.ok(g.calls.includes(`branch -D ${fix.branch}`));

  // A search crash after a good scan: scanned is true, the issue state unknown.
  const searchBroken = fakeSonar();
  searchBroken.searchIssues = async () => { throw new Error('HTTP 502'); };
  const out2 = await land({ verdict: provenVerdict, fix, issue, config, sonarClient: searchBroken, git: fakeGit().git, scan: fakeScan().scan, token: TOKEN });
  assert.deepEqual([out2.stagingConfirm.scanned, out2.stagingConfirm.issueClosed], [true, null]);
  assert.match(out2.stagingConfirm.reason, /HTTP 502/);
});

test('CONFIRM_ON_STAGING=0 turns the staging confirmation off', async () => {
  const config = loadConfig({ HOME: '/home/x', CONFIRM_ON_STAGING: '0' });
  const sc = fakeScan();
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient: fakeSonar(), git: fakeGit().git, scan: sc.scan });
  assert.equal(out.landed, true);
  assert.deepEqual(out.stagingConfirm, { scanned: false, issueClosed: null, seconds: 0, reason: 'staging confirmation is off' });
  assert.equal(sc.calls.length, 0);
});

// ---- enclosingBlock ----

const lines = (...ls) => ls.join('\n');

const IS_DATE = lines(
  /*  1 */ "import assertString from './util/assertString';",
  /*  2 */ '',
  /*  3 */ '/**',
  /*  4 */ ' * Checks a date.',
  /*  5 */ ' */',
  /*  6 */ 'export default function isDate(input, options) {',
  /*  7 */ '  if (typeof options === \'string\') {',
  /*  8 */ '    options = { format: options };',
  /*  9 */ '  }',
  /* 10 */ '',
  /* 11 */ '  // nested blocks below',
  /* 12 */ '  for (const part of input.split(\'-\')) {',
  /* 13 */ '    if (parseInt(part, 10) < 0) {',
  /* 14 */ '      return false;',
  /* 15 */ '    }',
  /* 16 */ '  }',
  /* 17 */ '  return true;',
  /* 18 */ '}',
  /* 19 */ '',
);

test('enclosingBlock covers a default-exported function with nested blocks', () => {
  assert.deepEqual(enclosingBlock(IS_DATE, [13, 13]), [6, 18]);
  assert.deepEqual(enclosingBlock(IS_DATE, [8, 14]), [6, 18]);
  assert.deepEqual(enclosingBlock(IS_DATE, [6, 6]), [6, 18]);
  assert.deepEqual(enclosingBlock(IS_DATE.replaceAll('\n', '\r\n'), [13, 13]), [6, 18]);
});

test('enclosingBlock picks the second of two helper functions', () => {
  const src = lines(
    /*  1 */ 'function pad(n) {',
    /*  2 */ '  return String(n).padStart(2, \'0\');',
    /*  3 */ '}',
    /*  4 */ '',
    /*  5 */ '// zips a date with its format',
    /*  6 */ 'function zip(date, format) {',
    /*  7 */ '  const out = [];',
    /*  8 */ '  for (let i = 0; i < format.length; i++) {',
    /*  9 */ '    out.push([date[i], format[i]]);',
    /* 10 */ '  }',
    /* 11 */ '  return out;',
    /* 12 */ '}',
  );
  assert.deepEqual(enclosingBlock(src, [9, 9]), [6, 12]);
  assert.deepEqual(enclosingBlock(src, [2, 2]), [1, 3]);
  // A change spanning both functions is not inside one block.
  assert.equal(enclosingBlock(src, [2, 9]), null);
});

test('enclosingBlock handles an arrow-function const', () => {
  const src = lines(
    /* 1 */ 'const toInt = (str, radix) => {',
    /* 2 */ '  return parseInt(str, radix || 10);',
    /* 3 */ '};',
    /* 4 */ 'export default toInt;',
  );
  assert.deepEqual(enclosingBlock(src, [2, 2]), [1, 3]);
});

test('enclosingBlock returns null for a change outside any function', () => {
  const src = lines(
    /* 1 */ "import a from './a';",
    /* 2 */ 'const LIMIT = parseInt(\'10\', 10);',
    /* 3 */ '',
    /* 4 */ 'function f() {',
    /* 5 */ '  return LIMIT;',
    /* 6 */ '}',
    /* 7 */ '',
    /* 8 */ 'export default f;',
  );
  assert.equal(enclosingBlock(src, [2, 2]), null); // would cross `function f() {`
  assert.equal(enclosingBlock(src, [7, 7]), null); // below a closed block
  assert.equal(enclosingBlock(src, [8, 8]), null); // no closing brace below
  assert.equal(enclosingBlock('  indented only;\n', [1, 1]), null); // no head above
  assert.equal(enclosingBlock(src, [0, 2]), null);
  assert.equal(enclosingBlock(src, [5, 99]), null);
});

test('enclosingBlock returns null for a block longer than the limit', () => {
  const body = Array.from({ length: 250 }, (_, i) => `  x += ${i};`);
  const src = lines('function big(x) {', ...body, '  return x;', '}');
  assert.equal(enclosingBlock(src, [100, 100]), null);
  assert.deepEqual(enclosingBlock(src, [100, 100], { maxLines: 300 }), [1, 253]);
  assert.equal(enclosingBlock(IS_DATE, [13, 13], { maxLines: 12 }), null);
  assert.deepEqual(enclosingBlock(IS_DATE, [13, 13], { maxLines: 13 }), [6, 18]);
});

test('prove mutates the whole enclosing function when the fix file has one', async () => {
  const { dir, config } = await setup();
  try {
    await mkdir(join(dir, 'src/lib'), { recursive: true });
    await writeFile(join(dir, fix.file), lines('function isInt(str) {', '  const n = parseInt(str, 10);', '  if (n < 0) {', '    return false;', '  }', '  return true;', '}'));
    const ex = fakeExec(dir, { mutants: killedAll });
    const verdict = await prove({
      fix: { ...fix, changedRange: [2, 2] }, issue, config, sonarClient: fakeSonar(), scan: fakeScan().scan, exec: ex.exec, now, token: TOKEN,
    });
    assert.equal(verdict.proven, true);
    assert.equal(verdict.evidence.mutation.mutate, 'src/lib/isInt.js:1-7');
    assert.equal(verdict.evidence.mutation.scope, 'function');
    assert.equal(verdict.evidence.mutation.total, 5);
    const stryker = ex.calls.find((c) => c.cmd === 'node_modules/.bin/stryker');
    assert.deepEqual(stryker.args.slice(-2), ['--mutate', 'src/lib/isInt.js:1-7']);

    // Over MAX_MUTATE_LINES: back to the changed lines ±2.
    const small = loadConfig({ HOME: '/home/x', TARGET_DIR: dir, MAX_MUTATE_LINES: '3' });
    const v2 = await prove({
      fix: { ...fix, changedRange: [2, 2] }, issue, config: small, sonarClient: fakeSonar(), scan: fakeScan().scan,
      exec: fakeExec(dir, { mutants: killedAll }).exec, now, token: TOKEN,
    });
    assert.deepEqual([v2.evidence.mutation.mutate, v2.evidence.mutation.scope], ['src/lib/isInt.js:1-4', 'changed-lines']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('enclosingBlock handles class method, getter, async generator method, and nested arrow callback', () => {
  const classHead = 'class ExcelReader {';
  const prefix = Array.from({ length: 150 }, (_, i) => `  // line ${i}`);
  const getter = [
    '  get name() {',
    '    return this._name;',
    '  }',
  ];
  const asyncGen = [
    '  async *_parse(stream) {',
    '    for await (const chunk of stream) {',
    '      yield chunk;',
    '    }',
    '  }',
  ];
  const methodWithCallback = [
    '  processItems(items) {',
    '    items.forEach((item) => {',
    '      this.handle(item);',
    '    });',
    '  }',
  ];
  const suffix = Array.from({ length: 100 }, (_, i) => `  // line ${i + 200}`);
  const classClose = '}';

  const src = lines(classHead, ...prefix, ...getter, ...asyncGen, ...methodWithCallback, ...suffix, classClose);

  // Getter starts at line 152, ends at line 154
  assert.deepEqual(enclosingBlock(src, [153, 153]), [152, 154]);

  // Async generator method starts at line 155, ends at line 159
  assert.deepEqual(enclosingBlock(src, [157, 157]), [155, 159]);

  // Nested arrow callback inside processItems:
  // processItems is lines 160-164. Arrow callback is lines 161-163.
  assert.deepEqual(enclosingBlock(src, [162, 162]), [161, 163]);
});

test('enclosingBlock falling back outward when inner block exceeds maxLines then to ±2', () => {
  const head = 'class BigClass {';
  const innerHead = '  method(items) {';
  const callbackHead = '    items.forEach((item) => {';
  const callbackBody = Array.from({ length: 210 }, (_, i) => `      item.x += ${i};`);
  const callbackClose = '    });';
  const innerClose = '  }';
  const classClose = '}';

  const src = lines(head, innerHead, callbackHead, ...callbackBody, callbackClose, innerClose, classClose);
  // Callback is lines 3..214 (212 lines > 200).
  // Method is lines 2..215 (214 lines > 200).
  // Class is lines 1..216 (216 lines > 200).
  // With maxLines = 200, none fit, so it returns null.
  assert.equal(enclosingBlock(src, [50, 50]), null);

  // With maxLines = 213, callback fits (212 lines <= 213).
  assert.deepEqual(enclosingBlock(src, [50, 50], { maxLines: 213 }), [3, 214]);

  // With maxLines = 215, callback fits (212 lines <= 215).
  assert.deepEqual(enclosingBlock(src, [50, 50], { maxLines: 215 }), [3, 214]);
});

test('enclosingBlock handles opentype-style .mjs function and class method syntax', () => {
  const opentypeSrc = lines(
    'function parseNameTable(data, start, ltag) {',
    '    const name = {};',
    '    const count = data.getUint16(start + 2);',
    '    if (count > 0) {',
    '        name.count = count;',
    '    }',
    '    return name;',
    '}',
    '',
    'class Font {',
    '    constructor(options) {',
    '        this.options = options;',
    '    }',
    '',
    '    parseName() {',
    '        return parseNameTable(this.data, 0);',
    '    }',
    '}',
  );

  // Line 5 inside `parseNameTable` at column 0 (lines 1..8)
  assert.deepEqual(enclosingBlock(opentypeSrc, [5, 5]), [1, 8]);

  // Line 12 inside `constructor` in `Font` class (lines 11..13)
  assert.deepEqual(enclosingBlock(opentypeSrc, [12, 12]), [11, 13]);

  // Line 16 inside `parseName` in `Font` class (lines 15..17)
  assert.deepEqual(enclosingBlock(opentypeSrc, [16, 16]), [15, 17]);
});

test('per-target maxMutateLines reaches enclosingBlock for that target and not for others', () => {
  const bigMethodHead = 'class StreamReader {';
  const methodHead = '  parseStream() {';
  const methodBody = Array.from({ length: 250 }, (_, i) => `    this.temp += ${i};`);
  const methodClose = '  }';
  const classClose = '}';

  const src = lines(bigMethodHead, methodHead, ...methodBody, methodClose, classClose);
  // Method is 252 lines long (lines 2..253).

  const excelTarget = { maxMutateLines: 300 };
  const validatorTarget = {}; // no override -> default 200

  const excelCfg = { maxMutateLines: excelTarget.maxMutateLines ?? 200 };
  const validatorCfg = { maxMutateLines: validatorTarget.maxMutateLines ?? 200 };

  // For exceljs target (maxMutateLines 300), 252-line method is enclosed
  assert.deepEqual(enclosingBlock(src, [50, 50], { maxLines: excelCfg.maxMutateLines }), [2, 253]);

  // For validator target (maxMutateLines 200), 252-line method exceeds limit and returns null
  assert.equal(enclosingBlock(src, [50, 50], { maxLines: validatorCfg.maxMutateLines }), null);
});

test('safety rule: NoCoverage on changed line causes refusal', async () => {
  const { dir, config } = await setup();
  try {
    await mkdir(join(dir, 'src/lib'), { recursive: true });
    await writeFile(join(dir, fix.file), lines('function isInt(str) {', '  const n = parseInt(str, 10);', '  if (n < 0) {', '    return false;', '  }', '  return true;', '}'));
    const mutants = [
      mutant('Killed', 1),
      mutant('NoCoverage', 2),
      mutant('Killed', 3),
      mutant('Killed', 6),
    ];
    const ex = fakeExec(dir, { mutants });
    const verdict = await prove({
      fix: { ...fix, changedRange: [2, 2] }, issue, config, sonarClient: fakeSonar(), scan: fakeScan().scan, exec: ex.exec, now, token: TOKEN,
    });
    assert.equal(verdict.proven, false);
    assert.equal(verdict.failedAt, 'mutation');
    assert.match(verdict.reason, /the changed line is not run by any test \(1 fake bug on it had no test coverage\)/);
    assert.deepEqual(verdict.evidence.mutation.changedLine, { total: 1, killed: 0, survived: 0, noCoverage: 1 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('safety rule: Survived on changed line causes refusal', async () => {
  const { dir, config } = await setup();
  try {
    await mkdir(join(dir, 'src/lib'), { recursive: true });
    await writeFile(join(dir, fix.file), lines('function isInt(str) {', '  const n = parseInt(str, 10);', '  if (n < 0) {', '    return false;', '  }', '  return true;', '}'));
    const mutants = [
      mutant('Killed', 1),
      mutant('Survived', 2, '""'),
      mutant('Killed', 3),
      mutant('Killed', 6),
    ];
    const ex = fakeExec(dir, { mutants });
    const verdict = await prove({
      fix: { ...fix, changedRange: [2, 2] }, issue, config, sonarClient: fakeSonar(), scan: fakeScan().scan, exec: ex.exec, now, token: TOKEN,
    });
    assert.equal(verdict.proven, false);
    assert.equal(verdict.failedAt, 'mutation');
    assert.equal(verdict.reason, 'a fake bug on the changed line itself survived');
    assert.deepEqual(verdict.evidence.mutation.changedLine, { total: 1, killed: 0, survived: 1, noCoverage: 0 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('safety rule: survivor at 90% is still refused', async () => {
  const { verdict } = await run({ exec: { mutants: [
    ...Array.from({ length: 9 }, () => mutant('Killed', 3)),
    mutant('Survived', 2, '""'),
  ] } });
  assert.equal(verdict.proven, false);
  assert.equal(verdict.failedAt, 'mutation');
  assert.equal(verdict.reason, 'a fake bug on the changed line itself survived');
  assert.equal(verdict.evidence.mutation.score, 0.9);
});

test('safety rule: all killed on changed line + block score 0.85 is proven', async () => {
  const { dir, config } = await setup();
  try {
    await mkdir(join(dir, 'src/lib'), { recursive: true });
    await writeFile(join(dir, fix.file), lines('function isInt(str) {', '  const n = parseInt(str, 10);', '  if (n < 0) {', '    return false;', '  }', '  return true;', '}'));
    const mutants = [
      mutant('Killed', 2),
      mutant('Killed', 2),
      ...Array.from({ length: 15 }, () => mutant('Killed', 3)),
      mutant('Survived', 1, '""'),
      mutant('Survived', 6, '""'),
      mutant('NoCoverage', 6),
    ];
    const ex = fakeExec(dir, { mutants });
    const verdict = await prove({
      fix: { ...fix, changedRange: [2, 2] }, issue, config, sonarClient: fakeSonar(), scan: fakeScan().scan, exec: ex.exec, now, token: TOKEN,
    });
    assert.equal(verdict.proven, true);
    assert.equal(verdict.evidence.mutation.score, 0.85);
    assert.deepEqual(verdict.evidence.mutation.changedLine, { total: 2, killed: 2, survived: 0, noCoverage: 0 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('safety rule: no direct mutants + block score 0.90 is refused', async () => {
  const { dir, config } = await setup();
  try {
    await mkdir(join(dir, 'src/lib'), { recursive: true });
    await writeFile(join(dir, fix.file), lines('function isInt(str) {', '  const n = parseInt(str, 10);', '  if (n < 0) {', '    return false;', '  }', '  return true;', '}'));
    const mutants = [
      ...Array.from({ length: 9 }, () => mutant('Killed', 3)),
      mutant('Survived', 6, '""'),
    ];
    const ex = fakeExec(dir, { mutants });
    const verdict = await prove({
      fix: { ...fix, changedRange: [2, 2] }, issue, config, sonarClient: fakeSonar(), scan: fakeScan().scan, exec: ex.exec, now, token: TOKEN,
    });
    assert.equal(verdict.proven, false);
    assert.equal(verdict.failedAt, 'mutation');
    assert.equal(verdict.reason, 'no direct mutants on the edited hunks');
    assert.equal(verdict.evidence.mutation.score, 0.9);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
