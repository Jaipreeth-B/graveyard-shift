import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import {
  findNewIssues, isIssueGone, land, mutateRange, passingCount, prove, pullRequestKey, redact, spawnExec, summarizeMutationReport,
} from '../src/crew/prover.js';

const TOKEN = 'squ_secret_token_123';
const issue = {
  key: 'AZissue-0001', rule: 'javascript:S7773', file: 'src/lib/isInt.js', line: 10,
  message: 'Prefer `Number.parseInt` over `parseInt`.', hash: 'h-target', tags: ['convention'],
};
const fix = {
  ok: true, branch: 'night-shift/fix-ssue0001', commit: 'abc1234', file: 'src/lib/isInt.js',
  changedRange: [2, 4], linesChanged: 2,
};

const mutant = (status, line = 3, replacement = '"x"') => ({
  id: String(Math.random()), mutatorName: 'StringLiteral', replacement, status,
  location: { start: { line, column: 1 }, end: { line, column: 5 } },
});
const report = (mutants) => ({ schemaVersion: '1.0', thresholds: { high: 80, low: 60 }, files: { 'src/lib/isInt.js': { language: 'javascript', source: '', mutants } } });

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'gs-prover-'));
  const config = loadConfig({ HOME: '/home/x', TARGET_DIR: dir });
  return { dir, config };
}

function fakeExec(dir, { testCode = 0, mutants = [], writeReport = true } = {}) {
  const calls = [];
  const exec = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    if (cmd === 'git') return { code: 0, stdout: '', stderr: '', seconds: 0 };
    if (cmd === 'node_modules/.bin/stryker') {
      if (writeReport) {
        await mkdir(join(dir, 'reports'), { recursive: true });
        await writeFile(join(dir, 'reports/mutation.json'), JSON.stringify(report(mutants)));
      }
      return { code: 0, stdout: 'done', stderr: '', seconds: 12.5 };
    }
    return { code: testCode, stdout: testCode ? '1 failing' : '  412 passing (3s)\n', stderr: '', seconds: 3.1 };
  };
  return { exec, calls };
}

// `gate` answers pull-request gate queries; a fix branch has no new-code baseline, so its gate is NONE.
function fakeSonar({
  fixIssues = [], stagingIssues = [issue], gate = { status: 'OK', failedConditions: [] },
  branchGate = { status: 'NONE', failedConditions: [] }, ceStatus = 'SUCCESS',
} = {}) {
  const calls = [];
  const status = typeof ceStatus === 'function' ? ceStatus : () => ceStatus;
  const client = {
    calls,
    async waitForCeTask(id) { calls.push(['waitForCeTask', id]); return { id, status: status(id) }; },
    async searchIssues(q) { calls.push(['searchIssues', q]); return q.branch === fix.branch ? fixIssues : stagingIssues; },
    async qualityGate(q) { calls.push(['qualityGate', q]); return q.pullRequest ? gate : branchGate; },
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
  const scan = async (opts) => { calls.push(opts); return opts.pullRequest ? prResult : result; };
  return { scan, calls };
}

let tick = 0;
const now = () => new Date(Date.UTC(2026, 11, 18, 2, 0, tick++));

const killedAll = [mutant('Killed'), mutant('Killed'), mutant('Timeout'), mutant('Killed'), mutant('Killed')];

async function run(opts = {}) {
  const { dir, config } = await setup();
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

test('score below threshold fails at mutation, with survivors', async () => {
  const mutants = [mutant('Killed'), mutant('Survived', 3, '""'), mutant('NoCoverage'), mutant('Killed')];
  const { verdict, calls, scanCalls, config } = await run({ exec: { mutants } });
  assert.equal(verdict.failedAt, 'mutation');
  assert.match(verdict.reason, /0\.50 below 0\.8/);
  const m = verdict.evidence.mutation;
  assert.deepEqual([m.killed, m.survived, m.noCoverage, m.total, m.score], [2, 1, 1, 4, 0.5]);
  assert.deepEqual(m.survivors, [{ file: 'src/lib/isInt.js', line: 3, replacement: '""' }]);
  const stryker = calls.find((c) => c.cmd === 'node_modules/.bin/stryker');
  assert.deepEqual(stryker.args, ['run', config.strykerConfigPath, '--mutate', 'src/lib/isInt.js:1-6']);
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
    projectKey: config.targetProjectKey, token: TOKEN,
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

test('isIssueGone matches by hash, or rule+file+message within 3 lines', () => {
  assert.equal(isIssueGone(issue, [{ ...issue, line: 40 }]), false);
  assert.equal(isIssueGone(issue, [{ ...issue, hash: 'other' }]), true);
  const noHash = { ...issue, hash: undefined };
  assert.equal(isIssueGone(noHash, [{ ...noHash, line: 13 }]), false);
  assert.equal(isIssueGone(noHash, [{ ...noHash, line: 14 }]), true);
  assert.equal(isIssueGone(noHash, [{ ...noHash, file: 'x.js' }]), true);
  assert.deepEqual(findNewIssues([issue, { ...issue, hash: 'z' }], [issue]).map((i) => i.hash), ['z']);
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
    return args[0] === 'rev-parse' ? 'def5678\n' : '';
  };
  return { git, calls };
}

const provenVerdict = {
  proven: true, failedAt: null, reason: 'ok',
  evidence: {
    tests: { passing: 412 },
    mutation: { killed: 9, total: 10, score: 0.9 },
    sonar: { gate: 'OK' },
  },
};

test('land merges ff-only, pushes, and writes the receipt and tag when proven', async () => {
  const { config } = await setup();
  const g = fakeGit();
  const sonarClient = fakeSonar();
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git, token: TOKEN });
  assert.deepEqual(out, { landed: true, stagingCommit: 'def5678', skipped: { merge: false, push: false, receipt: false } });
  assert.deepEqual(g.calls, [
    `checkout ${config.stagingBranch}`,
    `merge-base --is-ancestor ${fix.commit} ${config.stagingBranch}`,
    `merge --ff-only ${fix.branch}`,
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
  assert.match(comment[2], /gate OK/);
  assert.match(comment[2], /Written by Tirion, proven by Graveyard Shift/);
  assert.ok(!comment[2].includes(TOKEN));
  assert.deepEqual(sonarClient.calls.find((c) => c[0] === 'setTags'), ['setTags', issue.key, ['convention', 'graveyard-shift-fixed']]);
  assert.deepEqual(sonarClient.calls.at(-1), ['deleteBranch', { projectKey: config.targetProjectKey, branch: fix.branch }]);
});

test('land does not push when pushStaging is off', async () => {
  const config = loadConfig({ HOME: '/home/x', PUSH_STAGING: '0' });
  const g = fakeGit();
  await land({ verdict: provenVerdict, fix, issue, config, sonarClient: fakeSonar(), git: g.git });
  assert.ok(!g.calls.some((c) => c.startsWith('push')));
});

test('land writes the refusal comment when not proven, and ignores not-found cleanup', async () => {
  const config = loadConfig({ HOME: '/home/x' });
  const g = fakeGit({ failOn: { prefix: 'branch -D', message: `error: branch '${fix.branch}' not found.` } });
  const sonarClient = fakeSonar();
  sonarClient.deleteBranch = async () => { throw new Error('SonarQube POST /api/project_branches/delete failed: HTTP 404: x'); };
  const verdict = { proven: false, failedAt: 'mutation', reason: 'no mutants on the changed lines', evidence: {} };
  const out = await land({ verdict, fix, issue: { ...issue, tags: undefined }, config, sonarClient, git: g.git });
  assert.deepEqual(out, { landed: false, stagingCommit: 'def5678', skipped: { merge: null, push: null, receipt: false } });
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
  await assert.rejects(
    land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: fakeGit().git, token: TOKEN }),
    (err) => !err.message.includes(TOKEN) && /HTTP 500 \*\*\*/.test(err.message),
  );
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
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git });
  assert.deepEqual(out, { landed: true, stagingCommit: 'def5678', skipped: { merge: true, push: true, receipt: true } });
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
  const out = await land({ verdict: provenVerdict, fix, issue, config, sonarClient, git: g.git });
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
  assert.deepEqual(out, { landed: false, stagingCommit: 'aaa', skipped: { merge: null, push: null, receipt: false } });
  assert.equal(calls[0], `git checkout ${config.stagingBranch}`);
});
