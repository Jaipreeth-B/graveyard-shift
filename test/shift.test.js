import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { collectFacts } from '../src/report/facts.js';
import { factCheck } from '../src/report/fact-check.js';
import { renderReport } from '../src/report/render.js';
import { openRunDir } from '../src/run/run-dir.js';
import { addRefusal, readRefuseList, refusedKeys } from '../src/shift/refuse-list.js';
import { fullProofDuration, projectProofTiming } from '../src/shift/proof-timing.js';
import { adaptiveScoutObservation, configForTarget, countLedger, fixId, isPidAlive, proofFacts, runShift, ShiftLockedError } from '../src/shift/shift.js';
import { parseShiftArgs, shiftArgv } from '../src/shift/args.js';

const SHIFT_ID = '2026-12-18T0100-shift';
const T0 = new Date('2026-12-17T19:30:00Z'); // 01:00 IST
const ISSUES = ['A', 'B', 'C', 'D'].map((k, i) => ({
  key: `AZ-${k}`, rule: 'javascript:S7773', file: `src/lib/${k}.js`, line: 10 + i, message: `fix ${k}`,
}));

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const readLines = async (path) => (await readFile(path, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));

async function setup() {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-shift-'));
  // No real gh or omega in tests: the handover PR is off and the omega binary does not exist.
  const config = loadConfig({ HOME: '/home/x', RUNS_DIR: runsDir, OPEN_PR: '0', OMEGA_BIN: join(runsDir, 'no-omega'), TARGET_DIR: '/home/x/ns-work/validator.js' });
  return { runsDir, config, shiftDir: join(runsDir, SHIFT_ID) };
}

function clock(start = T0) {
  let t = start.getTime();
  const now = () => new Date(t);
  now.advance = (ms) => { t += ms; };
  return now;
}

function fakeGit() {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'rev-parse') throw new Error('no MERGE_HEAD');
    return '';
  };
  return { git, calls };
}

/**
 * A fake runOneFix: picks the first pool issue not in deps.exclude (or the one already saved in the fix folder),
 * then acts out the next planned outcome: proven | refused | gaveup | throw | fail.
 */
function fakeRunOneFix(pool, plan) {
  const calls = [];
  const queue = [...plan];
  const fn = async ({ config, deps, runId }) => {
    calls.push({ runId, shiftAttempt: config.shiftAttempt, exclude: [...deps.exclude], journal: process.env.OMEGA_TOOL_JOURNAL_DIR });
    const rd = openRunDir({ runsDir: config.runsDir, runId, now: deps.now });
    if (rd.isDone()) return { status: 'already-finished', runId, state: rd.readState() };
    let issue = rd.readState().steps.scout_pick?.issue;
    if (issue === undefined) {
      if (typeof deps.sonarClient?.searchIssues === 'function') {
        const raw = await deps.sonarClient.searchIssues({ projectKey: config.targetProjectKey, branch: config.stagingBranch });
        const found = raw.find((i) => !deps.exclude.includes(i.key));
        issue = found ? { key: found.key, rule: found.rule, file: found.file ?? 'src/index.js', line: found.line ?? 1, message: found.message } : null;
      } else {
        issue = pool.find((i) => !deps.exclude.includes(i.key)) ?? null;
      }
      rd.saveStep('scout_pick', { issue, source: 'mcp', candidates: issue ? 1 : 0 });
    }
    if (!issue) {
      rd.saveStep('prover_land', { skipped: true, outcome: 'nothing to land', reason: 'no issue picked' });
      rd.writeDone({ outcome: 'nothing to land' });
      return { status: 'finished', runId, state: rd.readState() };
    }
    if (deps.countTirion && deps.surgeon) await deps.surgeon({ issue, config });
    const step = queue.shift() ?? 'proven';
    if (step === 'throw') throw new Error('Omega exploded');
    if (typeof step === 'string' && step.startsWith('throw:')) throw new Error(step.slice(6));
    if (step === 'fail') return { status: 'failed', runId, state: rd.readState(), workflowStatus: 'failed' };
    if (step === 'gaveup') {
      rd.saveStep('surgeon_fix', { ok: false, reason: 'change too big', tirion: { status: 'refused', usd: 0.1, provider: 'main', model: 'claude-opus-5-5' } });
      rd.saveStep('prover_land', { skipped: true, outcome: 'nothing to land', reason: 'change too big' });
    } else {
      rd.saveStep('surgeon_fix', { ok: true, commit: 'abc', tirion: { status: 'success', usd: 0.1, provider: 'main', model: 'claude-opus-5-5' } });
      rd.saveStep('prover_prove', step === 'proven'
        ? { proven: true, evidence: { mutation: { scope: 'function', score: 0.9, total: 20 } } }
        : { proven: false });
      rd.saveStep('prover_land', step === 'proven'
        ? { landed: true, outcome: 'proven', reason: 'all good', failedAt: null, stagingConfirm: { scanned: true, issueClosed: true, seconds: 50 } }
        : { landed: false, outcome: 'refused', reason: 'fake bugs survived', failedAt: 'mutation' });
    }
    rd.writeDone({ outcome: rd.readState().steps.prover_land.outcome });
    return { status: 'finished', runId, state: rd.readState() };
  };
  return { fn, calls };
}

function deps({ run, git = fakeGit().git, now = clock(), ...rest }) {
  return { runOneFix: run?.fn, git, now, isPidAlive: () => false, runDrill: async () => ({ passed: true, items: [], badFixes: [], counts: {} }), ...rest };
}

function savedFix(root, shift, fix, target, file, outcome, range, startedAt) {
  const dir = join(root, shift, fix);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(root, shift, 'shift.json'), JSON.stringify({ startedAt, fixes: [{ runId: fix, target }] }));
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ steps: {
    scout_pick: { target, issue: { key: `${shift}-${fix}`, file, line: 10 } },
    prover_prove: { evidence: { mutation: { mutate: `${file}:${range}` } } },
    prover_land: { outcome, failedAt: outcome === 'refused' ? 'mutation' : null },
  } }));
  writeFileSync(join(dir, 'done.json'), '{}');
}

test('Adaptive Scout observes three matching historical mutation refusals, invalidates before a landing, and stays isolated', async () => {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-adaptive-'));
  try {
    for (let i = 1; i <= 3; i++) savedFix(runsDir, `old-${i}`, 'fix-01', 'target-a', 'src/x.js', 'refused', '5-18', `2026-12-1${i}T00:00:00.000Z`);
    const issue = { target: 'target-a', file: 'src/x.js', line: 10 };
    assert.equal(adaptiveScoutObservation({ runsDir, issue }).decision, 'would-defer');
    assert.equal(adaptiveScoutObservation({ runsDir, issue: { ...issue, target: 'target-b' } }).decision, 'no-defer');
    assert.equal(adaptiveScoutObservation({ runsDir, issue: { ...issue, line: 30 } }).decision, 'no-defer');
    savedFix(runsDir, 'landing', 'fix-01', 'target-a', 'src/x.js', 'proven', '5-18', '2026-12-14T00:00:00.000Z');
    assert.equal(adaptiveScoutObservation({ runsDir, issue }).decision, 'no-defer');
    assert.equal(adaptiveScoutObservation({ runsDir, issue, deadline: '2026-12-18T01:00:10.000Z', now: new Date('2026-12-18T01:00:00.000Z') }).estimatedRemainingSeconds, 10);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('proof timing projection is pure, conservative, target-scoped, and deferred below five samples', () => {
  assert.equal(fullProofDuration({ startedAt: '2026-12-18T00:00:00.000Z', finishedAt: '2026-12-18T00:00:12.500Z' }), 12.5);
  assert.equal(fullProofDuration({ startedAt: 'not-a-date', finishedAt: '2026-12-18T00:00:12.500Z' }), null);
  const records = [
    ...[10, 20, 30, 40].map((proofSeconds) => ({ target: 'target-a', proofSeconds, proofComplete: true })),
    { target: 'target-b', proofSeconds: 999, proofComplete: true },
    { target: 'target-a', proofSeconds: 1, proofComplete: false },
  ];
  const deferred = projectProofTiming({ records, target: 'target-a', remainingSeconds: 360 });
  assert.equal(deferred.timingDecision, 'deferred');
  assert.equal(deferred.projectedSeconds, null);
  assert.equal(deferred.enoughTimeRemains, null);

  const viable = projectProofTiming({
    records: [...records, { target: 'target-a', proofSeconds: 50, proofComplete: true }],
    target: 'target-a',
    remainingSeconds: 349,
  });
  assert.equal(viable.timingSamples, 5);
  assert.equal(viable.p90Seconds, 50);
  assert.equal(viable.handoverReserveSeconds, 300);
  assert.equal(viable.projectedSeconds, 350);
  assert.equal(viable.enoughTimeRemains, false);
  assert.equal(projectProofTiming({ records: [...records, { target: 'target-a', proofSeconds: 50, proofComplete: true }], target: 'target-a', remainingSeconds: 350 }).enoughTimeRemains, true);
});

test('Adaptive Scout ignores malformed and incomplete history and orders fix-100 after fix-99', async () => {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-adaptive-invalid-'));
  try {
    mkdirSync(join(runsDir, 'broken', 'fix-01'), { recursive: true });
    writeFileSync(join(runsDir, 'broken', 'shift.json'), '{not json');
    writeFileSync(join(runsDir, 'broken', 'fix-01', 'done.json'), '{}');
    writeFileSync(join(runsDir, 'broken', 'fix-01', 'state.json'), '{not json');

    savedFix(runsDir, 'ordered-99', 'fix-99', 'target-a', 'src/x.js', 'refused', '5-18', '2026-12-12T00:00:00.000Z');
    savedFix(runsDir, 'ordered-100', 'fix-100', 'target-a', 'src/x.js', 'proven', 'not-a-range', '2026-12-12T00:00:00.000Z');
    mkdirSync(join(runsDir, 'incomplete', 'fix-01'), { recursive: true });
    writeFileSync(join(runsDir, 'incomplete', 'shift.json'), JSON.stringify({ startedAt: '2026-12-13T00:00:00.000Z', fixes: [] }));
    writeFileSync(join(runsDir, 'incomplete', 'fix-01', 'state.json'), JSON.stringify({ steps: { scout_pick: { issue: { file: 'src/x.js' } } } }));

    const result = adaptiveScoutObservation({ runsDir, issue: { target: 'target-a', file: 'src/x.js', line: 10 } });
    assert.equal(result.decision, 'no-defer'); // fix-100 landed without a range and invalidated fix-99
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('refuse-list: addRefusal writes atomically with an IST time; refusedKeys lists the keys', async () => {
  const { runsDir } = await setup();
  try {
    assert.deepEqual(readRefuseList(runsDir), { issues: {} });
    assert.deepEqual(refusedKeys(runsDir), []);
    addRefusal(runsDir, 'AZ-A', { rule: 'r', file: 'f.js', line: 3, reason: 'nope', failedAt: 'tests', shiftId: 's', fix: 's/fix-01' }, () => T0);
    addRefusal(runsDir, 'AZ-B', { reason: 'also nope', shiftId: 's', fix: 's/fix-02' }, () => T0);
    const list = await readJson(join(runsDir, 'refuse-list.json'));
    assert.deepEqual(list.issues['AZ-A'], {
      rule: 'r', file: 'f.js', line: 3, reason: 'nope', failedAt: 'tests', refusedAt: '2026-12-18T01:00:00.000+05:30', shiftId: 's', fix: 's/fix-01',
    });
    assert.deepEqual(refusedKeys(runsDir), ['AZ-A', 'AZ-B']);
    assert.deepEqual(readdirSync(runsDir).filter((f) => f.endsWith('.tmp')), []);
    assert.throws(() => addRefusal(runsDir, '', { reason: 'x' }), /issue key/);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('bin/refuse-list.js list and forget subcommands', async () => {
  const { runsDir } = await setup();
  try {
    addRefusal(runsDir, 'KEY1', { rule: 'r1', file: 'a.js', line: 10, reason: 'issue S1 is still present', shiftId: 's1', fix: 's1/fix-01' });
    addRefusal(runsDir, 'KEY2', { rule: 'r2', file: 'b.js', line: 20, reason: 'mutation score 0.50', shiftId: 's1', fix: 's1/fix-02' });

    const listRun = spawnSync(process.execPath, ['bin/refuse-list.js', 'list', '--runs-dir', runsDir], { encoding: 'utf8' });
    assert.equal(listRun.status, 0);
    assert.ok(listRun.stdout.includes('KEY1'));
    assert.ok(listRun.stdout.includes('KEY2'));

    const forgetRun = spawnSync(process.execPath, ['bin/refuse-list.js', 'forget', '--shift', 's1', '--reason-contains', 'is still present', '--runs-dir', runsDir], { encoding: 'utf8' });
    assert.equal(forgetRun.status, 0);
    assert.ok(forgetRun.stdout.includes('Removed 1 entries'));

    const listRun2 = spawnSync(process.execPath, ['bin/refuse-list.js', 'list', '--runs-dir', runsDir], { encoding: 'utf8' });
    assert.ok(!listRun2.stdout.includes('KEY1'));
    assert.ok(listRun2.stdout.includes('KEY2'));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a shift: ledger, refuse-list, exclude list, workspace reset and clock-out when no issues are left', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 3), ['proven', 'refused', 'gaveup']);
    const g = fakeGit();
    const result = await runShift({ config, deps: deps({ run, git: g.git }), shiftId: SHIFT_ID, options: { stagingScan: false } });
    assert.deepEqual(result, {
      status: 'finished', stopReason: 'no issues left', counts: { tried: 3, proven: 1, refused: 2, crewErrorFixes: 0, crewErrors: 0, fixes: 3 },
    });
    assert.deepEqual(run.calls.map((c) => c.runId), ['fix-01', 'fix-02', 'fix-03', 'fix-04']);
    assert.deepEqual(run.calls.map((c) => c.exclude), [[], ['AZ-A'], ['AZ-B', 'AZ-A'], ['AZ-B', 'AZ-C', 'AZ-A']]);
    assert.equal(run.calls[1].journal, join(shiftDir, 'fix-02', 'journal'));

    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(ledger.deadline, '2026-12-18T07:30:00.000+05:30');
    assert.equal(ledger.policy.version, 2);
    assert.equal(ledger.policy.limits.maxTirionCalls, config.maxTirionCalls);
    assert.deepEqual(ledger.policy.targets['validator.js']?.allowedPaths, ['src/']);
    assert.deepEqual(ledger.fixes.map(({ n, runId, issueKey, outcome }) => ({ n, runId, issueKey, outcome })), [
      { n: 1, runId: 'fix-01', issueKey: 'AZ-A', outcome: 'proven' },
      { n: 2, runId: 'fix-02', issueKey: 'AZ-B', outcome: 'refused' },
      { n: 3, runId: 'fix-03', issueKey: 'AZ-C', outcome: 'refused' },
      { n: 4, runId: 'fix-04', issueKey: null, outcome: 'nothing to land' },
    ]);
    const facts = ({ mutationScope, mutationScore, mutants, stagingConfirmed }) => ({ mutationScope, mutationScore, mutants, stagingConfirmed });
    assert.deepEqual(facts(ledger.fixes[0]), { mutationScope: 'function', mutationScore: 0.9, mutants: 20, stagingConfirmed: true });
    assert.ok(!('mutationScope' in ledger.fixes[1]) && !('stagingConfirmed' in ledger.fixes[1]));
    assert.equal(ledger.stopped.reason, 'no issues left');

    const refused = readRefuseList(runsDir).issues;
    assert.deepEqual(Object.keys(refused).sort(), ['AZ-B', 'AZ-C']);
    assert.equal(refused['AZ-B'].reason, 'fake bugs survived');
    assert.equal(refused['AZ-B'].failedAt, 'mutation');
    assert.equal(refused['AZ-B'].fix, `${SHIFT_ID}/fix-02`);
    assert.equal(refused['AZ-C'].reason, 'Surgeon gave up: change too big');
    assert.equal(refused['AZ-C'].file, 'src/lib/C.js');

    // Each new fix starts from a clean staging checkout.
    assert.equal(g.calls.filter((c) => c === 'checkout night-shift/staging').length, 4);
    assert.deepEqual(g.calls.slice(0, 4), ['rev-parse -q --verify MERGE_HEAD', 'reset --hard', 'clean -fd', 'checkout night-shift/staging']);

    const done = await readJson(join(shiftDir, 'done.json'));
    assert.deepEqual(done.counts, result.counts);
    assert.equal(existsSync(join(shiftDir, 'lock')), false);
    const events = (await readLines(join(shiftDir, 'log.jsonl'))).map((e) => e.event);
    assert.deepEqual(events.slice(-7), [
      'shift.stopped', 'shift.clocked_out', 'chronicler.rejected',
      'report.written', 'report.teamwork', 'report.fact_check', 'report.pr',
    ]);
    assert.equal(events.includes('shift.clock_in'), false);

    const again = await runShift({ config, deps: deps({ run }), shiftId: SHIFT_ID });
    assert.deepEqual(again, { status: 'already-finished', counts: result.counts, stopReason: 'no issues left' });
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('refused issues stay excluded on a new shift unless retryRefused', async () => {
  const { runsDir, config } = await setup();
  try {
    addRefusal(runsDir, 'AZ-A', { reason: 'old refusal', shiftId: 'old', fix: 'old/fix-01' });
    const run = fakeRunOneFix(ISSUES.slice(0, 2), ['proven']);
    await runShift({ config, deps: deps({ run }), shiftId: 'shift-two', options: { stagingScan: false, maxFixes: 1 } });
    assert.deepEqual(run.calls[0].exclude, ['AZ-A']);
    assert.equal((await readJson(join(runsDir, 'shift-two', 'shift.json'))).fixes[0].issueKey, 'AZ-B');

    const retry = fakeRunOneFix(ISSUES.slice(0, 2), ['proven']);
    await runShift({ config, deps: deps({ run: retry }), shiftId: 'shift-three', options: { stagingScan: false, maxFixes: 1, retryRefused: true } });
    assert.deepEqual(retry.calls[0].exclude, []);
    assert.equal((await readJson(join(runsDir, 'shift-three', 'shift.json'))).fixes[0].issueKey, 'AZ-A');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('per-target prior refusals are isolated, retryRefused bypasses them, and ledger exclusions remain', async () => {
  const { runsDir, config } = await setup();
  try {
    const targets = [
      { name: 'target-a', key: 'target-a', dir: '/home/x/ns-work/target-a', priorRefusalKeys: ['PRIOR-A'] },
      { name: 'target-b', key: 'target-b', dir: '/home/x/ns-work/target-b', priorRefusalKeys: ['PRIOR-B'] },
    ];
    const targetConfig = { ...config, targets };
    assert.deepEqual(configForTarget(targetConfig, targets[0]).priorRefusalKeys, ['PRIOR-A']);
    assert.deepEqual(configForTarget(targetConfig, targets[1]).priorRefusalKeys, ['PRIOR-B']);
    const run = fakeRunOneFix([
      { key: 'PRIOR-A', rule: 'r', file: 'src/a.js', line: 1 },
      { key: 'LIVE', rule: 'r', file: 'src/live.js', line: 1 },
    ], ['proven']);
    const first = await runShift({ config: targetConfig, deps: deps({ run }), shiftId: 'prior-default', options: { stagingScan: false, maxFixes: 1 } });
    assert.deepEqual(run.calls[0].exclude, ['PRIOR-A']);
    assert.equal((await readJson(join(runsDir, 'prior-default', 'shift.json'))).fixes[0].issueKey, 'LIVE');

    const retryDir = join(runsDir, 'prior-retry');
    mkdirSync(retryDir, { recursive: true });
    writeFileSync(join(retryDir, 'shift.json'), JSON.stringify({
      shiftId: 'prior-retry', startedAt: '2026-12-18T01:00:00.000+05:30', deadline: '2026-12-18T07:30:00.000+05:30',
      options: { hours: 6.5, maxFixes: 2, retryRefused: true, stagingScan: false, drill: 'off' }, clockedIn: true,
      crewErrors: 0, crewErrorStreak: 0, fixes: [{ n: 1, runId: 'fix-01', issueKey: 'LEDGER', outcome: 'proven' }],
    }));
    const retryRun = fakeRunOneFix([
      { key: 'PRIOR-A', rule: 'r', file: 'src/a.js', line: 1 },
      { key: 'LEDGER', rule: 'r', file: 'src/ledger.js', line: 1 },
    ], ['proven']);
    await runShift({ config: targetConfig, deps: deps({ run: retryRun }), shiftId: 'prior-retry', options: { drill: 'off' } });
    assert.deepEqual(retryRun.calls[0].exclude, ['LEDGER']);
    assert.equal(first.status, 'finished');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('stops: max fixes reached and deadline passed', async () => {
  const { runsDir, config } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES, []);
    const max = await runShift({ config, deps: deps({ run }), shiftId: 'max', options: { stagingScan: false, maxFixes: 2 } });
    assert.equal(max.stopReason, 'max fixes reached');
    assert.equal(max.counts.fixes, 2);

    const now = clock();
    const slow = fakeRunOneFix(ISSUES, []);
    const slowFn = slow.fn;
    slow.fn = async (args) => { now.advance(40 * 60 * 1000); return slowFn(args); };
    const late = await runShift({ config, deps: deps({ run: slow, now }), shiftId: 'late', options: { stagingScan: false, hours: 1 } });
    assert.equal(late.stopReason, 'deadline passed');
    assert.equal(late.counts.fixes, 2); // started at 0 and 40 minutes; at 80 minutes the deadline had passed
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a missing fix step with a no-model error stops the shift as quota exhaustion', async () => {
  const { runsDir, config } = await setup();
  try {
    const run = { fn: async () => ({ status: 'failed', error: 'no model available for configured provider' }), calls: [] };
    const result = await runShift({ config, deps: deps({ run }), shiftId: SHIFT_ID, options: { stagingScan: false } });
    assert.equal(result.stopReason, 'no model available for configured provider');
    assert.equal(result.counts.crewErrors, 0);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a lost connection resumes the same fix and counts no crew error', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['throw:fetch failed', 'proven']);
    const now = clock();
    const result = await runShift({
      config,
      deps: deps({ run, now, sonarIsUp: async () => true, sleep: async (ms) => now.advance(ms) }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false },
    });
    assert.deepEqual(run.calls.map((call) => call.runId), ['fix-01', 'fix-01', 'fix-02']);
    assert.equal(result.counts.crewErrors, 0);
    assert.equal(result.counts.proven, 1);
    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.deepEqual(ledger.connectionWaits.map(({ fix, seconds, back }) => ({ fix, seconds, back })), [{ fix: 'fix-01', seconds: 10, back: true }]);
    const events = await readLines(join(shiftDir, 'log.jsonl'));
    assert.equal(events.filter((entry) => entry.event === 'shift.connection_lost').length, 1);
    assert.equal(events.filter((entry) => entry.event === 'shift.connection_back').length, 1);
    assert.equal(events.some((entry) => entry.event === 'shift.crew_error'), false);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('three lost connections in a row do not stop the shift', async () => {
  const { runsDir, config } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['throw:fetch failed', 'throw:fetch failed', 'throw:fetch failed', 'proven']);
    const now = clock();
    const result = await runShift({
      config,
      deps: deps({ run, now, sonarIsUp: async () => true, sleep: async (ms) => now.advance(ms) }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false },
    });
    assert.notEqual(result.stopReason, '3 crew errors in a row');
    assert.equal(result.counts.crewErrors, 0);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a fix that loses the connection more than 5 times becomes a normal crew error', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['throw:fetch failed', 'throw:fetch failed', 'throw:fetch failed', 'throw:fetch failed', 'throw:fetch failed', 'throw:fetch failed', 'throw:fetch failed', 'proven']);
    const now = clock();
    const result = await runShift({
      config,
      deps: deps({ run, now, sonarIsUp: async () => true, sleep: async (ms) => now.advance(ms) }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false },
    });
    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(ledger.connectionWaits.filter((entry) => entry.fix === 'fix-01').length, 5);
    assert.equal(ledger.attempts['fix-01'], 2);
    assert.equal(ledger.fixes.find((fix) => fix.runId === 'fix-01').outcome, 'crew_error');
    assert.equal(run.calls.at(-1).runId, 'fix-02');
    assert.equal(result.counts.crewErrors, 2);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('an ordinary crew error with SonarQube up is counted as before', async () => {
  const { runsDir, config } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['throw', 'proven']);
    const now = clock();
    const result = await runShift({
      config,
      deps: deps({ run, now, sonarIsUp: async () => true, sleep: async (ms) => now.advance(ms) }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false },
    });
    assert.deepEqual(run.calls.map((call) => call.runId), ['fix-01', 'fix-01', 'fix-02']);
    assert.equal(result.counts.crewErrors, 1);
    assert.equal(result.counts.proven, 1);
    assert.equal((await readJson(join(runsDir, SHIFT_ID, 'shift.json'))).connectionWaits.length, 0);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a connection that never returns still ends with a report on time', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['throw:fetch failed', 'throw:fetch failed']);
    const now = clock();
    let reports = 0;
    const result = await runShift({
      config,
      deps: deps({ run, now, sonarIsUp: async () => false, sleep: async (ms) => now.advance(ms), report: async () => { reports++; } }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false, hours: 1 },
    });
    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(result.status, 'finished');
    assert.ok(now().getTime() <= Date.parse(ledger.deadline));
    assert.equal(ledger.connectionWaits[0].back, false);
    assert.equal(reports, 1);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a restart while waiting resumes the same fix and keeps the count', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const now = clock();
    const firstRun = fakeRunOneFix(ISSUES.slice(0, 1), ['throw:fetch failed']);
    await assert.rejects(runShift({
      config,
      deps: deps({ run: firstRun, now, sonarIsUp: async () => true, sleep: async () => { throw new Error('killed process'); } }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false },
    }), /killed process/);
    const secondRun = fakeRunOneFix(ISSUES.slice(0, 1), ['proven']);
    await runShift({
      config,
      deps: deps({ run: secondRun, now, sonarIsUp: async () => true, sleep: async (ms) => now.advance(ms) }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false },
    });
    assert.equal(secondRun.calls[0].runId, 'fix-01');
    assert.equal(secondRun.calls.some((call) => call.runId === 'fix-02'), true);
    assert.equal((await readJson(join(shiftDir, 'shift.json'))).connectionWaits.length, 1);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('the incident timeline shows the lost and returned connection and the fact check passes', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['throw:fetch failed', 'refused']);
    const now = clock();
    await runShift({
      config,
      deps: deps({ run, now, sonarIsUp: async () => true, sleep: async (ms) => now.advance(ms), report: false }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false },
    });
    const facts = await collectFacts(shiftDir);
    const markdown = renderReport(facts);
    assert.match(markdown, /Connection lost on fix-01/);
    assert.match(markdown, /Connection is back after 10 s/);
    const checked = await factCheck(markdown, shiftDir);
    assert.equal(checked.passed, true, JSON.stringify(checked));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a crew error retries the same fix folder once (it resumes) and succeeds', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['throw', 'proven']);
    const result = await runShift({ config, deps: deps({ run }), shiftId: SHIFT_ID, options: { stagingScan: false } });
    assert.deepEqual(run.calls.map((c) => c.runId), ['fix-01', 'fix-01', 'fix-02']);
    assert.deepEqual(run.calls.map((c) => c.shiftAttempt), [1, 2, 1]);
    assert.deepEqual(result.counts, { tried: 1, proven: 1, refused: 0, crewErrorFixes: 0, crewErrors: 1, fixes: 1 });
    const lines = await readLines(join(shiftDir, 'log.jsonl'));
    assert.match(lines.find((l) => l.event === 'shift.crew_error').message, /Crew error on fix-01: Omega exploded; retrying fix-01 once/);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('clock-in runs coverageCommand before scan and continues when it fails', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const execCalls = [];
    const scanCalls = [];
    const customConfig = {
      ...config,
      targets: [
        {
          name: 'target-with-cov',
          key: 'key1',
          dir: '/tmp/target1',
          stagingBranch: 'stage',
          coverageCommand: ['npm', 'run', 'coverage'],
        },
      ],
    };
    const customExec = async (cmd, args, opts) => {
      execCalls.push({ cmd, args, opts });
      if (cmd === 'npm') return { code: 1, seconds: 1.5 }; // simulate failure
      return { code: 0, seconds: 0.5 };
    };
    const customScan = async (args) => {
      scanCalls.push(args);
      return { ok: true, seconds: 2 };
    };
    const run = fakeRunOneFix(ISSUES.slice(0, 1), []);
    await runShift({
      config: customConfig,
      deps: deps({ run, exec: customExec, scan: customScan }),
      shiftId: SHIFT_ID,
      options: { stagingScan: true },
    });

    assert.equal(execCalls.length, 1);
    assert.deepEqual(execCalls[0], {
      cmd: 'npm',
      args: ['run', 'coverage'],
      opts: { cwd: '/tmp/target1', timeoutMs: config.commandTimeoutMs },
    });
    assert.equal(scanCalls.length, 1);

    const logLines = await readLines(join(shiftDir, 'log.jsonl'));
    const covLog = logLines.find((l) => l.event === 'shift.coverage');
    assert.ok(covLog);
    assert.equal(covLog.ok, false);
    assert.equal(covLog.target, 'target-with-cov');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a crew error twice moves on without refusing the issue; 3 crew errors in a row stop the shift', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES, ['throw', 'fail', 'throw', 'throw']);
    const result = await runShift({ config, deps: deps({ run }), shiftId: SHIFT_ID, options: { stagingScan: false } });
    assert.equal(result.stopReason, '3 crew errors in a row');
    assert.deepEqual(run.calls.map((c) => c.runId), ['fix-01', 'fix-01', 'fix-02', 'fix-02']);
    assert.deepEqual(result.counts, { tried: 2, proven: 0, refused: 0, crewErrorFixes: 2, crewErrors: 4, fixes: 2 });
    const refused = readRefuseList(runsDir).issues;
    assert.deepEqual(refused, {});
    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(ledger.fixes[0].crewError, true);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a restart resumes the unfinished fix folder first, without a reset, and takes over a stale lock', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    mkdirSync(shiftDir, { recursive: true });
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({
      shiftId: SHIFT_ID, startedAt: '2026-12-18T01:00:00.000+05:30', deadline: '2026-12-18T07:30:00.000+05:30',
      options: { hours: 6.5, maxFixes: 1, retryRefused: false, stagingScan: true }, clockedIn: true,
      crewErrors: 0, crewErrorStreak: 0, fixes: [],
    }));
    const fix = openRunDir({ runsDir: shiftDir, runId: 'fix-01' });
    fix.saveStep('scout_pick', { issue: ISSUES[2], source: 'mcp', candidates: 1 });
    fix.saveStep('surgeon_fix', { ok: true, commit: 'abc' });
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    writeFileSync(join(shiftDir, 'lock'), `${dead}\n`);

    const run = fakeRunOneFix(ISSUES, ['proven']);
    const g = fakeGit();
    const scans = [];
    const result = await runShift({
      config, shiftId: SHIFT_ID, options: { maxFixes: 5 },
      deps: { ...deps({ run, git: g.git }), isPidAlive, scan: async () => { scans.push(1); return { ok: true }; } },
    });
    assert.equal(result.stopReason, 'max fixes reached'); // the saved options win over this restart's options
    assert.deepEqual(run.calls.map((c) => c.runId), ['fix-01']);
    assert.deepEqual(g.calls, [
      'rev-list --count master..night-shift/staging',
      'log -1 --format=%B abc',
      'show --numstat --format= abc',
      'rev-list --count master..night-shift/staging',
      'merge-base --is-ancestor abc night-shift/staging',
    ]);
    assert.deepEqual(scans, []);
    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(ledger.fixes[0].issueKey, 'AZ-C');
    const lines = await readLines(join(shiftDir, 'log.jsonl'));
    assert.equal(lines[0].event, 'shift.stale_lock');
    assert.equal(lines[0].message, `Previous crew (pid ${dead}) stopped without clocking out; taking over`);
    assert.equal(lines[1].event, 'shift.resumed');
    assert.equal(lines[1].message, 'Restarted after a crash: fix-01 had finished surgeon_fix; finished steps will not run again');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a live lock refuses to start; isPidAlive tells live from dead', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    mkdirSync(shiftDir, { recursive: true });
    writeFileSync(join(shiftDir, 'lock'), '4242\n');
    const run = fakeRunOneFix(ISSUES, []);
    await assert.rejects(
      runShift({ config, deps: { ...deps({ run }), isPidAlive: (pid) => pid === 4242 }, shiftId: SHIFT_ID }),
      (err) => err instanceof ShiftLockedError && /another crew is working on this shift \(pid 4242\)/.test(err.message),
    );
    assert.equal(run.calls.length, 0);
    assert.equal(existsSync(join(shiftDir, 'shift.json')), false);
    assert.equal(isPidAlive(process.pid), true);
    assert.equal(isPidAlive(spawnSync(process.execPath, ['-e', '0']).pid), false);
    assert.equal(isPidAlive(0), false);
    assert.equal(isPidAlive(-1), false);
    assert.equal(isPidAlive(Number.NaN), false);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('the deadline is fixed at the first start and does not move on a restart', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const now = clock();
    const run = fakeRunOneFix(ISSUES, ['proven']);
    let resets = 0;
    const crashingGit = (args) => {
      if (args[0] === 'checkout' && ++resets === 2) throw new Error('simulated crash');
      if (args[0] === 'rev-parse') throw new Error('none');
      return '';
    };
    await assert.rejects(
      runShift({ config, deps: deps({ run, git: crashingGit, now }), shiftId: SHIFT_ID, options: { stagingScan: false, hours: 1 } }),
      /simulated crash/,
    );
    const first = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(first.deadline, '2026-12-18T02:00:00.000+05:30');

    now.advance(2 * 3600 * 1000);
    const result = await runShift({ config, deps: deps({ run, now }), shiftId: SHIFT_ID, options: { stagingScan: false, hours: 6.5 } });
    assert.equal(result.stopReason, 'deadline passed');
    const after = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(after.deadline, first.deadline);
    assert.equal(after.startedAt, first.startedAt);
    const resumed = (await readLines(join(shiftDir, 'log.jsonl'))).find((l) => l.event === 'shift.resumed');
    assert.equal(resumed.message, 'Restarted after a crash: no fix was in progress');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('clock-in scans staging in the target dir and waits for the analysis, once', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix([], []);
    const scans = [];
    const waited = [];
    const result = await runShift({
      config, shiftId: SHIFT_ID, options: {},
      deps: {
        ...deps({ run }),
        token: 'squ_shift_secret',
        scan: async (opts) => { scans.push(opts); return { ok: true, ceTaskId: 'ce-1', seconds: 9 }; },
        sonarClient: { waitForCeTask: async (id) => { waited.push(id); return { status: 'SUCCESS' }; } },
      },
    });
    assert.equal(result.stopReason, 'no issues left');
    assert.equal(scans.length, 1);
    assert.equal(scans[0].cwd, config.targetDir);
    assert.equal(scans[0].branch, 'night-shift/staging');
    assert.equal(scans[0].projectKey, config.targetProjectKey);
    assert.equal(scans[0].sources, 'src');
    assert.equal(scans[0].tests, 'test');
    assert.deepEqual(waited, ['ce-1']);
    const lines = await readLines(join(shiftDir, 'log.jsonl'));
    const clockIn = lines.find((l) => l.event === 'shift.clock_in');
    assert.match(clockIn.message, /^Clock-in: scanned night-shift\/staging .*\(SUCCESS\)$/);
    assert.match(clockIn.at, /\+05:30$/);
    assert.equal((await readJson(join(shiftDir, 'shift.json'))).clockedIn, true);

    // A failing scan is logged and the shift carries on.
    const failing = await runShift({
      config, shiftId: 'scan-fails', options: {},
      deps: { ...deps({ run }), scan: async () => { throw new Error('scanner missing'); } },
    });
    assert.equal(failing.status, 'finished');
    const failLine = (await readLines(join(runsDir, 'scan-fails', 'log.jsonl'))).find((l) => l.event === 'shift.clock_in');
    assert.match(failLine.message, /staging scan failed \(scanner missing\)/);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('with the real runOneFix: Scout gets the exclude list and each fix folder is a normal run folder', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const excludes = [];
    const fakeCrew = {
      async scout({ exclude }) {
        excludes.push(exclude);
        const issue = ISSUES.slice(0, 2).find((i) => !exclude.includes(i.key)) ?? null;
        return { issue, source: 'mcp', candidates: issue ? 1 : 0 };
      },
      async surgeon({ issue }) {
        return { ok: true, branch: `night-shift/fix-${issue.key}`, commit: 'c0ffee1', file: issue.file, changedRange: [1, 1], linesChanged: 1 };
      },
      async prove() {
        return { proven: true, failedAt: null, reason: 'all good', evidence: {} };
      },
      async land() {
        return { landed: true, stagingCommit: 'c0ffee1' };
      },
      async runDrill() {
        return { passed: true, items: [], badFixes: [], counts: {} };
      },
    };
    const result = await runShift({
      config, shiftId: SHIFT_ID, options: { stagingScan: false },
      deps: { ...fakeCrew, git: fakeGit().git, now: clock(), isPidAlive: () => false },
    });
    assert.deepEqual(result, { status: 'finished', stopReason: 'no issues left', counts: { tried: 2, proven: 2, refused: 0, crewErrorFixes: 0, crewErrors: 0, fixes: 2 } });
    assert.deepEqual(excludes, [[], ['AZ-A'], ['AZ-A', 'AZ-B']]);
    for (const n of [1, 2, 3]) {
      assert.equal(existsSync(join(shiftDir, fixId(n), 'done.json')), true);
      assert.equal(existsSync(join(shiftDir, fixId(n), 'state.json')), true);
    }
    const fixLog = await readLines(join(shiftDir, 'fix-01', 'log.jsonl'));
    assert.ok(fixLog.some((l) => l.event === 'surgeon.fixed'));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('countLedger and fixId', () => {
  assert.equal(fixId(2), 'fix-02');
  assert.equal(fixId(123), 'fix-123');
  assert.deepEqual(countLedger({ fixes: [{ outcome: 'proven' }, { outcome: 'refused' }, { outcome: 'nothing to land' }], crewErrors: 2 }),
    { tried: 2, proven: 1, refused: 1, crewErrorFixes: 0, crewErrors: 2, fixes: 2 });
});

test('proofFacts keeps only the mutation and staging facts that are known', () => {
  assert.deepEqual(proofFacts(undefined), {});
  assert.deepEqual(proofFacts({ steps: { prover_prove: { skipped: true }, prover_land: { skipped: true } } }), {});
  assert.deepEqual(proofFacts({
    steps: {
      prover_prove: { evidence: { mutation: { scope: 'changed-lines', score: null, total: 0 } } },
      prover_land: { stagingConfirm: { scanned: false, issueClosed: null, seconds: 0, reason: 'not landed' } },
    },
  }), { mutationScope: 'changed-lines', mutants: 0 });
  assert.deepEqual(proofFacts({
    steps: {
      prover_prove: { evidence: { mutation: { scope: 'function', score: 1, total: 12 } } },
      prover_land: { stagingConfirm: { scanned: true, issueClosed: false, seconds: 40 } },
    },
  }), { mutationScope: 'function', mutationScore: 1, mutants: 12, stagingConfirmed: false });
});

test('shift arguments parse and round-trip with an explicit shift id', () => {
  const parsed = parseShiftArgs(['--hours', '2.5', '--max-fixes=3', '--retry-refused', '--no-staging-scan'], () => T0);
  assert.deepEqual(parsed, {
    shiftId: '2026-12-18T0100-shift', options: { hours: 2.5, maxFixes: 3, retryRefused: true, stagingScan: false, drill: 'full' },
  });
  assert.deepEqual(shiftArgv(parsed), ['--shift-id', '2026-12-18T0100-shift', '--hours', '2.5', '--max-fixes', '3', '--retry-refused', '--no-staging-scan']);
  assert.deepEqual(parseShiftArgs(shiftArgv(parsed)), parsed);
  const adaptive = parseShiftArgs(['--shift-id', 'adaptive-shift', '--adaptive-scout']);
  assert.equal(adaptive.options.adaptiveScout, true);
  assert.deepEqual(shiftArgv(adaptive), ['--shift-id', 'adaptive-shift', '--adaptive-scout']);
  assert.deepEqual(shiftArgv(parseShiftArgs(['--shift-id', 'x'])), ['--shift-id', 'x']);
  assert.throws(() => parseShiftArgs(['--max-fixes', '1.5']), /whole number/);
  assert.throws(() => parseShiftArgs(['--hours', '0']), /positive number/);
  assert.throws(() => parseShiftArgs(['--bogus']), /Unknown argument: --bogus/);
  assert.throws(() => parseShiftArgs(['--shift-id', '../x']), /Invalid run id/);
});

test('Tirion call cap stops the shift', async () => {
  const { runsDir, config } = await setup();
  try {
    const cappedConfig = { ...config, maxTirionCalls: 2 };
    const run = fakeRunOneFix(ISSUES, ['proven', 'proven', 'proven']);
    const result = await runShift({ config: cappedConfig, deps: { ...deps({ run }), countTirion: true, surgeon: async () => ({ tirion: { calls: 1, usd: 0.1, providerRole: 'main' } }), runDrill: async () => ({ passed: true }) }, shiftId: 'cap-shift', options: { stagingScan: false, drill: 'off' } });
    assert.equal(result.stopReason, 'Tirion call cap reached');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('fire drill: full/quick/off, done-once across restart, failed drill stops night', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    let drillRan = 0;
    const fakeDrill = async ({ shiftDir }) => {
      drillRan++;
      const data = { passed: true, items: [], badFixes: [], counts: {} };
      writeFileSync(join(shiftDir, 'drill.json'), JSON.stringify(data));
      return data;
    };
    const run = fakeRunOneFix(ISSUES.slice(0, 1), ['proven']);

    await runShift({ config, deps: { ...deps({ run }), runDrill: fakeDrill }, shiftId: 'd-off', options: { stagingScan: false, drill: 'off' } });
    assert.equal(drillRan, 0);

    await runShift({ config, deps: { ...deps({ run }), runDrill: fakeDrill }, shiftId: SHIFT_ID, options: { stagingScan: false, drill: 'full' } });
    assert.equal(drillRan, 1);
    assert.equal(existsSync(join(shiftDir, 'drill.json')), true);

    drillRan = 0;
    await rm(join(shiftDir, 'done.json'), { force: true });
    await runShift({ config, deps: { ...deps({ run }), runDrill: fakeDrill }, shiftId: SHIFT_ID, options: { stagingScan: false, drill: 'full' } });
    assert.equal(drillRan, 0);

    const failingDrill = async () => ({ passed: false, setupError: 'fail', items: [], badFixes: [], counts: {} });
    const run2 = fakeRunOneFix(ISSUES, ['proven']);
    const failedRes = await runShift({ config, deps: { ...deps({ run: run2 }), runDrill: failingDrill }, shiftId: 'd-fail', options: { stagingScan: false, drill: 'full' } });
    assert.equal(failedRes.stopReason, 'fire drill failed');
    assert.equal(failedRes.counts.fixes, 0);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('multi-target: scout moves to next target when first target has no open issues', async () => {
  const { runsDir } = await setup();
  try {
    const config = loadConfig({
      HOME: '/home/x',
      RUNS_DIR: runsDir,
      OPEN_PR: '0',
      OMEGA_BIN: join(runsDir, 'no-omega'),
      TARGETS_JSON: JSON.stringify([
        { dir: '/home/x/ns-work/validator.js', key: 'mohanakrishna090033_validator-night-shift' },
        { dir: '/home/x/ns-work/dayjs', key: 'mohanakrishna090033_dayjs-night-shift' },
      ]),
    });

    const sonarClient = {
      searchIssues: async ({ projectKey }) => {
        if (projectKey === 'mohanakrishna090033_validator-night-shift') {
          return [];
        }
        if (projectKey === 'mohanakrishna090033_dayjs-night-shift') {
          return [
            { key: 'DAYJS-01', rule: 'javascript:S7773', component: 'dayjs:src/index.js', line: 12, message: 'fix dayjs' },
          ];
        }
        return [];
      },
    };

    const run = fakeRunOneFix(
      [{ key: 'DAYJS-01', rule: 'javascript:S7773', file: 'src/index.js', line: 12, message: 'fix dayjs' }],
      ['proven'],
    );

    const result = await runShift({
      config,
      deps: deps({ run, sonarClient }),
      shiftId: SHIFT_ID,
      options: { stagingScan: false, maxFixes: 1 },
    });

    assert.equal(result.status, 'finished');
    const ledger = await readJson(join(runsDir, SHIFT_ID, 'shift.json'));
    assert.equal(ledger.fixes[0].target, 'dayjs');
    assert.equal(ledger.fixes[0].issueKey, 'DAYJS-01');

    const logLines = await readLines(join(runsDir, SHIFT_ID, 'log.jsonl'));
    const exhaustedEvent = logLines.find((l) => l.event === 'shift.target_exhausted');
    assert.ok(exhaustedEvent);
    assert.equal(exhaustedEvent.target, 'validator.js');
    assert.equal(exhaustedEvent.checked, 0);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('multi-target fixes rotate round-robin after each terminal attempt', async () => {
  const { runsDir } = await setup();
  try {
    const config = loadConfig({
     HOME: '/home/x', RUNS_DIR: runsDir, OPEN_PR: '0', OMEGA_BIN: join(runsDir, 'no-omega'),
     TARGETS_JSON: JSON.stringify([
       { dir: '/home/x/ns-work/A', key: 'key-A' },
       { dir: '/home/x/ns-work/B', key: 'key-B' },
       { dir: '/home/x/ns-work/C', key: 'key-C' },
     ]),
    });
    const issues = {
     'key-A': [{ key: 'A-1' }, { key: 'A-2' }],
     'key-B': [{ key: 'B-1' }, { key: 'B-2' }],
     'key-C': [{ key: 'C-1' }, { key: 'C-2' }],
    };
    const run = fakeRunOneFix([], ['proven', 'proven', 'proven', 'proven']);
    const result = await runShift({
     config,
     deps: deps({
       run,
       sonarClient: { searchIssues: async ({ projectKey }) => issues[projectKey] ?? [] },
     }),
     shiftId: SHIFT_ID,
     options: { stagingScan: false, maxFixes: 4 },
    });

    assert.equal(result.stopReason, 'max fixes reached');
    const ledger = await readJson(join(runsDir, SHIFT_ID, 'shift.json'));
    assert.deepEqual(ledger.fixes.map((fix) => fix.target), ['A', 'B', 'C', 'A']);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('receipts carry the target name', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const run = fakeRunOneFix(ISSUES.slice(0, 2), ['proven', 'refused']);
    await runShift({ config, deps: deps({ run }), shiftId: SHIFT_ID, options: { stagingScan: false } });
    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(ledger.fixes.length, 3);
    for (const fix of ledger.fixes) {
      assert.ok('target' in fix);
      assert.equal(fix.target, 'validator.js');
    }
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('regression: multi-target target 1 exhausted logs shift.target_exhausted, no ledger entry, proves on target 2, single Scout call per fix', async () => {
  const { runsDir } = await setup();
  try {
    const config = loadConfig({
      HOME: '/home/x',
      RUNS_DIR: runsDir,
      OPEN_PR: '0',
      OMEGA_BIN: join(runsDir, 'no-omega'),
      TARGETS_JSON: JSON.stringify([
        { dir: '/home/x/ns-work/validator.js', key: 'key-validator' },
        { dir: '/home/x/ns-work/dayjs', key: 'key-dayjs' },
      ]),
    });
    let scoutCalls = 0;
    const fakeCrew = {
      async scout({ config: tCfg }) {
        scoutCalls++;
        if (tCfg.targetProjectKey === 'key-validator') {
          return { issue: null, source: 'mcp', candidates: 0, totalChecked: 4 };
        }
        const issue = { key: 'DAYJS-01', rule: 'javascript:S7773', file: 'src/index.js', line: 12, message: 'fix dayjs' };
        return { issue, source: 'mcp', candidates: 1, totalChecked: 1 };
      },
      async surgeon({ issue }) {
        return { ok: true, branch: `night-shift/fix-${issue.key}`, commit: 'c0ffee1', file: issue.file, changedRange: [1, 1], linesChanged: 1 };
      },
      async prove() {
        return { proven: true, failedAt: null, reason: 'all good', evidence: {} };
      },
      async land() {
        return { landed: true, stagingCommit: 'c0ffee1' };
      },
      async runDrill() {
        return { passed: true, items: [], badFixes: [], counts: {} };
      },
    };

    const result = await runShift({
      config,
      deps: { ...fakeCrew, git: fakeGit().git, now: clock(), isPidAlive: () => false },
      shiftId: SHIFT_ID,
      options: { stagingScan: false, maxFixes: 1 },
    });

    assert.equal(result.status, 'finished');
    assert.equal(scoutCalls, 2);

    const ledger = await readJson(join(runsDir, SHIFT_ID, 'shift.json'));
    assert.equal(ledger.fixes.length, 1);
    assert.equal(ledger.fixes[0].target, 'dayjs');
    assert.equal(ledger.fixes[0].issueKey, 'DAYJS-01');
    assert.equal(ledger.fixes[0].outcome, 'proven');

    const logLines = await readLines(join(runsDir, SHIFT_ID, 'log.jsonl'));
    const exhaustedEvent = logLines.find((l) => l.event === 'shift.target_exhausted');
    assert.ok(exhaustedEvent);
    assert.equal(exhaustedEvent.target, 'validator.js');
    assert.equal(exhaustedEvent.checked, 4);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('regression: Scout error retries on same target, logs crew_error, does not log target_exhausted', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    let scoutCalls = 0;
    const fakeCrew = {
      async scout() {
        scoutCalls++;
        if (scoutCalls === 1) {
          throw new Error('Sonar MCP search failed');
        }
        const issue = ISSUES[0];
        return { issue, source: 'mcp', candidates: 1, totalChecked: 1 };
      },
      async surgeon({ issue }) {
        return { ok: true, branch: `night-shift/fix-${issue.key}`, commit: 'c0ffee1', file: issue.file, changedRange: [1, 1], linesChanged: 1 };
      },
      async prove() {
        return { proven: true, failedAt: null, reason: 'all good', evidence: {} };
      },
      async land() {
        return { landed: true, stagingCommit: 'c0ffee1' };
      },
      async runDrill() {
        return { passed: true, items: [], badFixes: [], counts: {} };
      },
    };

    const result = await runShift({
      config,
      deps: { ...fakeCrew, git: fakeGit().git, now: clock(), isPidAlive: () => false },
      shiftId: SHIFT_ID,
      options: { stagingScan: false, maxFixes: 1 },
    });

    assert.equal(result.status, 'finished');
    assert.equal(result.counts.proven, 1);
    assert.equal(result.counts.crewErrors, 1);

    const logLines = await readLines(join(shiftDir, 'log.jsonl'));
    const crewErr = logLines.find((l) => l.event === 'shift.crew_error');
    assert.ok(crewErr);
    assert.match(crewErr.message, /Sonar MCP search failed/);

    const exhausted = logLines.find((l) => l.event === 'shift.target_exhausted');
    assert.equal(exhausted, undefined);

    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(ledger.fixes.length, 1);
    assert.equal(ledger.fixes[0].issueKey, 'AZ-A');
    assert.equal(ledger.fixes[0].outcome, 'proven');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('no model available stops an infra failure without retrying and persists the reason', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    let calls = 0;
    const run = { fn: async ({ config: fc, deps, runId }) => {
      calls++;
      const rd = openRunDir({ runsDir: fc.runsDir, runId, now: deps.now });
      rd.saveStep('scout_pick', { issue: ISSUES[0] });
      rd.saveStep('surgeon_fix', { ok: false, infra: true, reason: 'no model available for surgeon' });
      return { status: 'failed', runId, state: rd.readState() };
    } };
    const result = await runShift({ config, deps: deps({ run }), shiftId: SHIFT_ID, options: { stagingScan: false } });
    assert.equal(calls, 1);
    assert.equal(result.stopReason, 'no model available for surgeon');
    const ledger = await readJson(join(shiftDir, 'shift.json'));
    assert.equal(ledger.stopped.reason, 'no model available for surgeon');
    assert.equal((await readLines(join(shiftDir, 'log.jsonl'))).some((l) => l.event === 'shift.no_model'), true);
  } finally { await rm(runsDir, { recursive: true, force: true }); }
});

test('crew attempt count is persisted and prevents a second retry after restart', async () => {
  const { runsDir, config, shiftDir } = await setup();
  try {
    const now = clock();
    const firstRun = { fn: async ({ config: fc, deps, runId }) => {
      const rd = openRunDir({ runsDir: fc.runsDir, runId, now: deps.now });
      rd.saveStep('scout_pick', { issue: ISSUES[0] });
      throw new Error('temporary infra');
    } };
    const options={stagingScan:false,maxFixes:1};
    await assert.rejects(runShift({config,shiftId:SHIFT_ID,options,deps:deps({run:firstRun,now,onLog:e=>{if(e.event==='shift.crew_error')throw new Error('simulated crash')}})}),/simulated crash/);
    const saved=await readJson(join(shiftDir,'shift.json'));
    assert.equal(saved.attempts['fix-01'],1);
    const starts=[];
    await runShift({config,shiftId:SHIFT_ID,options,deps:deps({now,run:{fn:async args=>{starts.push(args.config.shiftAttempt);return firstRun.fn(args)}}})});
    assert.deepEqual(starts,[2]);
  } finally { await rm(runsDir, { recursive: true, force: true }); }
});
