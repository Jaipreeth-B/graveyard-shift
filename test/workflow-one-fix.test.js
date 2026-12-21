import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as defaultFs from 'node:fs';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { interactionToTraceEvent, istIso, makeRunId, openRunDir } from '../src/run/run-dir.js';
import {
  createOneFixWorkflow, describeWorkflowFailure, isIndeterminateRefusal, runOneFix, stageResults, STEP_IDS,
} from '../src/workflow/one-fix.js';

const TOKEN = 'squ_workflow_secret_42';
const RUN_ID = '2026-12-18T0130-one-fix';
const issue = {
  key: 'AZissue-0001', rule: 'javascript:S7773', file: 'src/lib/isInt.js', line: 10,
  message: 'Prefer `Number.parseInt` over `parseInt`.', hash: 'h1',
};
const fixResult = {
  ok: true, branch: 'night-shift/fix-ssue0001', commit: 'abc1234', file: issue.file,
  changedRange: [10, 10], linesChanged: 2, tirion: { status: 'success', usd: 0.1, seconds: 3 },
};
const provenVerdict = {
  proven: true, failedAt: null, reason: 'all good',
  evidence: {
    tests: { exitCode: 0, seconds: 2, passing: 120 },
    mutation: { killed: 4, survived: 0, noCoverage: 0, total: 4, score: 1 },
    sonar: { issueGone: true, newIssueCount: 0, gate: 'OK' },
  },
  startedAt: 'x', finishedAt: 'y',
};

async function setup() {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-one-fix-'));
  process.env.OMEGA_TOOL_JOURNAL_DIR = join(runsDir, RUN_ID, 'journal');
  const config = loadConfig({ HOME: '/home/x', RUNS_DIR: runsDir });
  return { runsDir, config, runDir: join(runsDir, RUN_ID) };
}

function fakeDeps({ pick = { issue, source: 'mcp', candidates: 3 }, fix = fixResult, verdict = provenVerdict,
  landing = { landed: true, stagingCommit: 'abc1234' }, surgeonImpl } = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      token: TOKEN,
      sonarClient: { name: 'fake-sonar' },
      mcpReader: { name: 'fake-mcp' },
      now: () => new Date('2026-12-17T20:00:00Z'),
      async scout(args) {
        calls.push('scout');
        assert.equal(args.sonarClient.name, 'fake-sonar');
        assert.equal(args.mcpReader.name, 'fake-mcp');
        return pick;
      },
      async surgeon(args) {
        calls.push('surgeon');
        assert.deepEqual(args.issue, issue);
        args.trace.record({ id: 'sub-1', kind: 'subagent.started', timestamp: 't', traceId: 'tr', runId: 'r', data: {} });
        return surgeonImpl ? surgeonImpl(args) : fix;
      },
      async prove(args) {
        calls.push('prove');
        assert.equal(args.fix.commit, fix.commit);
        assert.equal(args.token, TOKEN);
        return verdict;
      },
      async land(args) {
        calls.push('land');
        assert.deepEqual(args.verdict, verdict);
        return landing;
      },
    },
  };
}

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const readLines = async (path) => (await readFile(path, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('makeRunId and istIso use India time', () => {
  const d = new Date('2026-12-17T20:00:00Z');
  assert.equal(istIso(d), '2026-12-18T01:30:00.000+05:30');
  assert.equal(makeRunId(d), RUN_ID);
  assert.equal(makeRunId(d, 'night'), '2026-12-18T0130-night');
});

test('openRunDir rejects unsafe run ids', () => {
  assert.throws(() => openRunDir({ runsDir: '/tmp', runId: '../x' }), /Invalid run id/);
  assert.throws(() => openRunDir({ runsDir: '/tmp', runId: undefined }), /Invalid run id/);
});

test('run dir writes state atomically, redacts secrets and appends trace', async () => {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-rundir-'));
  try {
    const seen = [];
    let fsyncCalled = 0;
    const customFs = {
      ...defaultFs,
      fsyncSync(...args) {
        fsyncCalled += 1;
        return defaultFs.fsyncSync(...args);
      },
    };
    const rd = openRunDir({ runsDir, runId: 'r1', secrets: [TOKEN], onLog: (e) => seen.push(e), fs: customFs });
    assert.deepEqual(rd.readState(), { runId: 'r1', steps: {} });
    assert.equal(rd.readCheckpoint(), null);
    assert.deepEqual(rd.readTrace(), []);
    assert.deepEqual(rd.readLog(), []);
    rd.saveStep('a', { value: `token ${TOKEN}` });
    assert.ok(fsyncCalled > 0, 'fsyncSync should be called on atomic write');
    assert.equal(rd.readState().steps.a.value, 'token ***');
    assert.equal(existsSync(`${rd.paths.state}.tmp`), false);
    rd.log('scout', 'e', `msg ${TOKEN}`, { extra: 1 });
    assert.equal(seen[0].message, 'msg ***');
    assert.equal(rd.readLog()[0].extra, 1);
    assert.equal(rd.appendTrace([{ id: 1 }]), 1);
    assert.equal(rd.appendTrace([{ id: 2 }, { id: 3 }]), 3);
    rd.writeCheckpoint({ workflowRunId: 'w', checkpoint: { id: 'c' } });
    assert.deepEqual(rd.readCheckpoint(), { workflowRunId: 'w', checkpoint: { id: 'c' } });
    assert.equal(rd.isDone(), false);
    rd.writeDone({ outcome: 'x' });
    assert.equal(rd.readDone().outcome, 'x');
    assert.ok((await readFile(rd.paths.log, 'utf8')).includes('***'));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('interactionToTraceEvent moves the payload under data', () => {
  assert.deepEqual(
    interactionToTraceEvent({ id: 'i', kind: 'agent.message.sent', timestamp: 't', message: { x: 1 } }, 'run'),
    { id: 'i', kind: 'agent.message.sent', timestamp: 't', traceId: 'run', runId: 'run', data: { message: { x: 1 } } },
  );
});

test('stageResults marks pass, fail and not run', () => {
  assert.deepEqual(stageResults(provenVerdict).map((s) => s.result), ['pass', 'pass', 'pass']);
  const failed = stageResults({ proven: false, failedAt: 'mutation', evidence: { tests: {}, mutation: { killed: 1, total: 4, score: 0.25 } } });
  assert.deepEqual(failed.map((s) => s.result), ['pass', 'fail', 'not run']);
  assert.match(failed[1].summary, /1\/4 \(score 25%\)/);
  assert.equal(failed[2].summary, '');
  assert.deepEqual(stageResults({ proven: false, failedAt: 'other', evidence: {} }).map((s) => s.result), ['not run', 'not run', 'not run']);
});

test('a Scout fallback to the Web API is logged with its reason', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const pick = { issue, source: 'api', candidates: 1, fallbackReason: 'Sonar MCP search_sonar_issues_in_projects failed: Organization is required' };
    const { deps } = fakeDeps({ pick });
    let scoutArgs;
    const scout = async (args) => { scoutArgs = args; return pick; };
    const out = await runOneFix({ config, deps: { ...deps, scout }, runId: RUN_ID });
    assert.equal(out.status, 'finished');
    assert.equal(scoutArgs.token, TOKEN);
    const state = await readJson(join(runDir, 'state.json'));
    assert.equal(state.steps.scout_pick.fallbackReason, pick.fallbackReason);
    const log = await readLines(join(runDir, 'log.jsonl'));
    const fb = log.find((l) => l.event === 'scout.fallback');
    assert.equal(fb.message, `Scout used the Web API because: ${pick.fallbackReason}`);
    assert.equal(fb.role, 'scout');
    assert.ok(log.indexOf(fb) < log.findIndex((l) => l.event === 'scout.picked'));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a Scout fallback without a reason is still logged, and MCP picks log no fallback', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps } = fakeDeps({ pick: { issue: null, source: 'api', candidates: 0 } });
    await runOneFix({ config, deps, runId: RUN_ID });
    const log = await readLines(join(runDir, 'log.jsonl'));
    assert.ok(log.some((l) => l.message === 'Scout used the Web API because: unknown (no reason given)'));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
  const again = await setup();
  try {
    const { deps } = fakeDeps();
    await runOneFix({ config: again.config, deps, runId: RUN_ID });
    const log = await readLines(join(again.runDir, 'log.jsonl'));
    assert.ok(!log.some((l) => l.event === 'scout.fallback'));
    assert.equal('fallbackReason' in (await readJson(join(again.runDir, 'state.json'))).steps.scout_pick, false);
  } finally {
    await rm(again.runsDir, { recursive: true, force: true });
  }
});

test('createOneFixWorkflow defines four tool steps in order', async () => {
  const { config, runsDir } = await setup();
  try {
    const { workflow, tools } = createOneFixWorkflow({ config });
    for (const id of STEP_IDS) assert.ok(tools.get(id), id);
    assert.equal(tools.get('scout_pick').annotations?.idempotent, true);
    assert.equal(tools.get('surgeon_fix').annotations?.idempotent, true);
    assert.equal(tools.get('prover_prove').annotations?.idempotent, true);
    assert.equal(tools.get('prover_land').annotations?.idempotent, undefined);
    const nodeIds = workflow.nodes.map((n) => n.id);
    assert.deepEqual(nodeIds.filter((id) => STEP_IDS.includes(id)), STEP_IDS);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('Scout memory counters persist in state and log once', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps } = fakeDeps({ pick: { issue, source: 'mcp', candidates: 3, recalledMemories: 4, memoryPicks: 2 } });
    await runOneFix({ config, deps, runId: RUN_ID });
    const state = await readJson(join(runDir, 'state.json'));
    assert.equal(state.steps.scout_pick.recalledMemories, 4);
    assert.equal(state.steps.scout_pick.memoryPicks, 2);
    const log = await readLines(join(runDir, 'log.jsonl'));
    assert.equal(log.filter((entry) => entry.event === 'scout.memory').length, 1);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('one-fix workflow runs Scout, Surgeon, Prover and land and records everything', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const printed = [];
    const { deps, calls } = fakeDeps();
    const out = await runOneFix({ config, deps: { ...deps, onLog: (e) => printed.push(e.message) }, runId: RUN_ID });
    assert.equal(out.status, 'finished');
    assert.equal(out.resumed, false);
    assert.deepEqual(calls, ['scout', 'surgeon', 'prove', 'land']);

    const state = await readJson(join(runDir, 'state.json'));
    assert.deepEqual(state.steps.scout_pick.issue, issue);
    assert.equal(state.steps.surgeon_fix.commit, 'abc1234');
    assert.equal(state.steps.prover_prove.proven, true);
    assert.equal(state.steps.prover_land.outcome, 'proven');
    assert.equal(state.steps.prover_land.landed, true);

    const log = await readLines(join(runDir, 'log.jsonl'));
    const messages = log.map((l) => l.message);
    assert.ok(messages.includes('Scout picked javascript:S7773 src/lib/isInt.js:10 via mcp'));
    for (const stage of ['tests', 'mutation', 'sonar']) {
      assert.ok(log.some((l) => l.event === `prover.${stage}` && l.result === 'pass'), stage);
    }
    assert.ok(messages.includes('Landed on staging abc1234'));
    assert.ok(log.every((l) => l.at.endsWith('+05:30') && l.role && l.event));
    assert.deepEqual(printed, messages);

    const trace = await readJson(join(runDir, 'trace.json'));
    const kinds = trace.map((e) => e.kind);
    assert.ok(kinds.indexOf('agent.context_lease.created') < kinds.indexOf('subagent.started'));
    assert.ok(kinds.indexOf('agent.task.delegated') < kinds.indexOf('subagent.started'));
    const sent = trace.filter((e) => e.kind === 'agent.message.sent');
    assert.equal(sent.length, 2);
    assert.equal(sent[0].data.message.intent, 'handoff');
    assert.deepEqual([sent[0].data.message.from.id, sent[0].data.message.to.id], ['surgeon', 'prover']);
    assert.equal(sent[0].data.message.content.commit, 'abc1234');
    assert.equal(sent[1].data.message.intent, 'response');
    assert.deepEqual([sent[1].data.message.from.id, sent[1].data.message.to.id], ['prover', 'scout']);
    assert.equal(sent[1].data.message.content.outcome, 'proven');
    const lease = trace.find((e) => e.kind === 'agent.context_lease.created');
    assert.equal(lease.runId, RUN_ID);
    assert.equal(lease.traceId, RUN_ID);
    assert.deepEqual(lease.data.contextLease.refs, [{ kind: 'file', id: issue.file }]);
    assert.equal(lease.data.contextLease.issuer.id, 'scout');
    assert.equal(lease.data.contextLease.holder.id, 'surgeon');
    const task = trace.find((e) => e.kind === 'agent.task.delegated').data.task;
    assert.equal(task.status, 'accepted');
    assert.deepEqual(task.contextLeaseIds, [lease.data.contextLease.id]);

    assert.ok(existsSync(join(runDir, 'checkpoint.json')));
    assert.equal((await readJson(join(runDir, 'done.json'))).outcome, 'proven');

    for (const f of ['state.json', 'log.jsonl', 'trace.json', 'checkpoint.json', 'done.json']) {
      assert.ok(!(await readFile(join(runDir, f), 'utf8')).includes(TOKEN), f);
    }

    const again = fakeDeps();
    const second = await runOneFix({ config, deps: again.deps, runId: RUN_ID });
    assert.equal(second.status, 'already-finished');
    assert.deepEqual(again.calls, []);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('surgeon_fix returns the saved fix without calling Tirion again', async () => {
  const { config, runsDir } = await setup();
  try {
    const rd = openRunDir({ runsDir, runId: RUN_ID });
    rd.saveStep('scout_pick', { issue, source: 'api', candidates: 1 });
    rd.saveStep('surgeon_fix', { ...fixResult, taskId: 't1' });
    const { deps, calls } = fakeDeps();
    const { tools } = createOneFixWorkflow({ config, deps });
    const out = await tools.get('surgeon_fix').execute({ runId: RUN_ID }, {});
    assert.equal(out.commit, 'abc1234');
    assert.deepEqual(calls, []);
    assert.deepEqual(rd.readTrace(), []);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a refused fix is recorded and reported back to Scout', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const verdict = { ...provenVerdict, proven: false, failedAt: 'mutation', reason: 'mutation score 0.25 below 0.8' };
    const { deps, calls } = fakeDeps({ verdict, landing: { landed: false, stagingCommit: 'base999' } });
    const out = await runOneFix({ config, deps, runId: RUN_ID });
    assert.equal(out.status, 'finished');
    assert.deepEqual(calls, ['scout', 'surgeon', 'prove', 'land']);
    const log = await readLines(join(runDir, 'log.jsonl'));
    assert.ok(log.some((l) => l.message === 'Refused: mutation mutation score 0.25 below 0.8'));
    assert.ok(log.some((l) => l.event === 'prover.sonar' && l.result === 'not run'));
    const trace = await readJson(join(runDir, 'trace.json'));
    const last = trace.filter((e) => e.kind === 'agent.message.sent').at(-1).data.message;
    assert.deepEqual(last.content.outcome, 'refused');
    assert.equal(last.content.failedAt, 'mutation');
    assert.equal((await readJson(join(runDir, 'done.json'))).outcome, 'refused');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('prover_land logs whether SonarQube confirmed the issue closed on staging', async () => {
  for (const [stagingConfirm, event, message] of [
    [{ scanned: true, issueClosed: true, seconds: 42.5 }, 'land.confirmed',
      'SonarQube confirms javascript:S7773 src/lib/isInt.js:10 is closed on staging (42.5s)'],
    [{ scanned: false, issueClosed: null, seconds: 3, reason: 'SonarQube staging scan failed (exit 2)' }, 'land.unconfirmed',
      'SonarQube did not confirm javascript:S7773 src/lib/isInt.js:10 is closed on staging: SonarQube staging scan failed (exit 2)'],
  ]) {
    const { config, runsDir, runDir } = await setup();
    try {
      const { deps } = fakeDeps({ landing: { landed: true, stagingCommit: 'abc1234', stagingConfirm } });
      await runOneFix({ config, deps, runId: RUN_ID });
      const state = await readJson(join(runDir, 'state.json'));
      assert.deepEqual(state.steps.prover_land.stagingConfirm, stagingConfirm);
      const log = await readLines(join(runDir, 'log.jsonl'));
      const entry = log.find((l) => l.event === event);
      assert.equal(entry?.message, message);
      assert.ok(!log.some((l) => l.event === (event === 'land.confirmed' ? 'land.unconfirmed' : 'land.confirmed')));
      const landedAt = log.findIndex((l) => l.event === 'land.landed');
      assert.ok(landedAt !== -1 && landedAt < log.indexOf(entry));
    } finally {
      await rm(runsDir, { recursive: true, force: true });
    }
  }
});

test('a proven fix whose merge fails is refused at merge', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps } = fakeDeps({ landing: { landed: false, stagingCommit: 'base999' } });
    await runOneFix({ config, deps, runId: RUN_ID });
    const state = await readJson(join(runDir, 'state.json'));
    assert.equal(state.steps.prover_land.outcome, 'refused');
    assert.equal(state.steps.prover_land.failedAt, 'merge');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('no issue: later steps skip and the run finishes', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps, calls } = fakeDeps({ pick: { issue: null, source: 'api', candidates: 0 } });
    const out = await runOneFix({ config, deps, runId: RUN_ID });
    assert.equal(out.status, 'finished');
    assert.deepEqual(calls, ['scout']);
    const state = await readJson(join(runDir, 'state.json'));
    assert.equal(state.steps.surgeon_fix.skipped, true);
    assert.equal(state.steps.prover_prove.skipped, true);
    assert.equal(state.steps.prover_land.skipped, true);
    assert.ok(!existsSync(join(runDir, 'trace.json')));
    assert.equal((await readJson(join(runDir, 'done.json'))).outcome, 'nothing to land');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a failed Surgeon tells Scout and Prover skips', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps, calls } = fakeDeps({ fix: { ok: false, reason: 'Tirion changed nothing', branch: 'b' } });
    await runOneFix({ config, deps, runId: RUN_ID });
    assert.deepEqual(calls, ['scout', 'surgeon']);
    const state = await readJson(join(runDir, 'state.json'));
    assert.equal(state.steps.prover_prove.reason, 'no fix to prove');
    assert.equal(state.steps.prover_land.reason, 'no fix to prove');
    const sent = (await readJson(join(runDir, 'trace.json'))).filter((e) => e.kind === 'agent.message.sent');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].data.message.to.id, 'scout');
    const log = await readLines(join(runDir, 'log.jsonl'));
    assert.ok(log.some((l) => l.message === 'Surgeon gave up: Tirion changed nothing'));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('shift attempt one retries a correctable empty Surgeon patch', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps } = fakeDeps({ fix: { ok: false, reason: 'no hunks found for src/lib/isInt.js' } });
    const out = await runOneFix({ config: { ...config, shiftAttempt: 1 }, deps, runId: RUN_ID });
    assert.equal(out.status, 'failed');
    assert.match(out.error, /Correctable patch: no hunks found for src\/lib\/isInt\.js/);
    const log = await readLines(join(runDir, 'log.jsonl'));
    assert.ok(log.some((l) => l.message === 'Surgeon gave up: no hunks found for src/lib/isInt.js'));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('workflow persists a no-model Surgeon failure for the shift quota handler', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const reason = 'no model available for configured provider';
    const { deps } = fakeDeps({ fix: { ok: false, infra: true, reason } });
    const out = await runOneFix({ config, deps, runId: RUN_ID });
    assert.equal(out.status, 'finished');
    assert.equal((await readJson(join(runDir, 'state.json'))).steps.surgeon_fix.reason, reason);
    assert.equal((await readJson(join(runDir, 'done.json'))).outcome, 'nothing to land');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a crashed step leaves a checkpoint and the next run resumes without repeating finished steps', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    let fail = true;
    const first = fakeDeps();
    let observations = 0;
    const crashing = {
      ...first.deps,
      observe: () => { observations += 1; return { observational: true, wouldDefer: true }; },
      async prove(args) {
        first.calls.push('prove');
        if (fail) throw new Error(`boom ${TOKEN}`);
        return first.deps.prove(args);
      },
    };
    const out1 = await runOneFix({ config, deps: crashing, runId: RUN_ID });
    assert.equal(out1.status, 'failed');
    assert.ok(existsSync(join(runDir, 'checkpoint.json')));
    assert.ok(!existsSync(join(runDir, 'done.json')));
    const log1 = await readLines(join(runDir, 'log.jsonl'));
    assert.ok(log1.some((l) => l.event === 'step.error' && l.message === 'prover_prove failed: boom ***'));

    fail = false;
    const out2 = await runOneFix({ config, deps: crashing, runId: RUN_ID });
    assert.equal(out2.status, 'finished');
    assert.equal(out2.resumed, true);
    assert.equal(first.calls.filter((c) => c === 'surgeon').length, 1);
    assert.equal(first.calls.filter((c) => c === 'scout').length, 1);
    assert.equal(first.calls.filter((c) => c === 'land').length, 1);
    assert.equal(observations, 1, 'resume must not double-count the observation');
    assert.equal((await readJson(join(runDir, 'state.json'))).steps.adaptive_observation.wouldDefer, true);
    assert.ok(existsSync(join(runDir, 'done.json')));
    const log2 = await readLines(join(runDir, 'log.jsonl'));
    const rerun = log2.filter((l) => l.event === 'prover.rerun');
    assert.equal(rerun.length, 1);
    assert.equal(rerun[0].message, 'Re-running the proof only');
    assert.ok(log1.every((l) => l.event !== 'prover.rerun'));
    for (const f of ['state.json', 'log.jsonl', 'checkpoint.json']) {
      assert.ok(!(await readFile(join(runDir, f), 'utf8')).includes(TOKEN), f);
    }
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a reused Surgeon fix is logged, still handed to the Prover, and Tirion is not called', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps, calls } = fakeDeps({ fix: { ...fixResult, reused: true, tirion: null } });
    const out = await runOneFix({ config, deps, runId: RUN_ID });
    assert.equal(out.status, 'finished');
    assert.deepEqual(calls, ['scout', 'surgeon', 'prove', 'land']);
    const log = await readLines(join(runDir, 'log.jsonl'));
    const reused = log.find((l) => l.event === 'surgeon.reused');
    assert.equal(reused.message, 'Fix already done (abc1234), not calling Tirion again');
    assert.ok(!log.some((l) => l.event === 'surgeon.fixed'));
    const sent = (await readJson(join(runDir, 'trace.json'))).filter((e) => e.kind === 'agent.message.sent');
    assert.equal(sent[0].data.message.intent, 'handoff');
    assert.deepEqual([sent[0].data.message.from.id, sent[0].data.message.to.id], ['surgeon', 'prover']);
    assert.equal(sent[0].data.message.content.commit, 'abc1234');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('if scout_pick returns untested: true, Surgeon is skipped and fix is refused at scout', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    let surgeonCalled = false;
    const deps = {
      token: TOKEN,
      sonarClient: { name: 'fake-sonar' },
      mcpReader: { name: 'fake-mcp' },
      now: () => new Date('2026-12-17T20:00:00Z'),
      async scout() {
        return {
          issue: { key: 'ISSUE-U1', rule: 'javascript:S7773', file: 'src/foo.js', line: 15, message: 'untested issue' },
          source: 'mcp',
          candidates: 1,
          untested: true,
          coverage: 'available',
        };
      },
      async surgeon() {
        surgeonCalled = true;
        return fixResult;
      },
      async prove() {
        assert.fail('prove must not be called');
      },
      async land() {
        assert.fail('land must not be called');
      },
    };

    const out = await runOneFix({ config, deps, runId: RUN_ID });
    assert.equal(out.status, 'finished');
    assert.equal(surgeonCalled, false);
    const state = out.state;
    assert.equal(state.steps.surgeon_fix.skipped, true);
    assert.equal(state.steps.prover_land.outcome, 'refused');
    assert.equal(state.steps.prover_land.failedAt, 'scout');
    assert.match(state.steps.prover_land.reason, /SonarQube coverage shows line 15 of src\/foo\.js is not run by any test/);

    const log = await readLines(join(runDir, 'log.jsonl'));
    assert.ok(log.some((l) => l.event === 'surgeon.skipped' && l.message.includes('SonarQube coverage shows line 15')));
    assert.ok(log.some((l) => l.event === 'land.refused' && l.message.includes('Refused: scout')));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

// Runs one-fix with a land that "dies" mid-landing, then leaves the run folder as a kill -9 would: the checkpoint and
// Omega's journal as they were while land ran (journal: prover_land "started", no outcome). A plain throw is not
// enough: Omega records it as a failed outcome and a resume runs the step again at a new superstep.
async function crashInsideLand({ config, runDir, deps }) {
  const journalDir = process.env.OMEGA_TOOL_JOURNAL_DIR;
  const snapshot = {};
  const crashing = {
    ...deps,
    async land() {
      for (const f of ['checkpoint.json', join('journal', 'tool-journal-runtime.json')]) {
        snapshot[f] = await readFile(join(runDir, f), 'utf8');
      }
      throw new Error('killed mid-landing');
    },
  };
  const out = await runOneFix({ config, deps: crashing, runId: RUN_ID });
  assert.equal(join(runDir, 'journal'), journalDir);
  for (const [f, text] of Object.entries(snapshot)) await writeFile(join(runDir, f), text);
  const last = JSON.parse(snapshot[join('journal', 'tool-journal-runtime.json')].trim().split('\n').at(-1));
  assert.deepEqual([last.input.name, last.status], ['prover_land', 'started']);
  return out;
}

test('runOneFix reconciles prover_land when Omega refuses to repeat it', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    // Run 1 is killed inside land: Omega's journal holds prover_land as started, so the effect is indeterminate.
    const out1 = await crashInsideLand({ config, runDir, deps: fakeDeps().deps });
    assert.equal(out1.status, 'failed');
    let state = await readJson(join(runDir, 'state.json'));
    assert.ok(state.steps.prover_prove);
    assert.equal(state.steps.prover_land, undefined);

    // Run 2: Omega refuses prover_land; the crew lands check-first itself.
    const second = fakeDeps({
      landing: { landed: true, stagingCommit: 'abc1234', skipped: { merge: true, push: true, receipt: false } },
    });
    const out2 = await runOneFix({ config, deps: second.deps, runId: RUN_ID });
    assert.equal(out2.status, 'finished');
    assert.equal(out2.resumed, true);
    assert.deepEqual(second.calls, ['land']);
    state = await readJson(join(runDir, 'state.json'));
    assert.equal(state.steps.prover_land.reconciled, true);
    assert.equal(state.steps.prover_land.outcome, 'proven');
    assert.equal((await readJson(join(runDir, 'done.json'))).outcome, 'proven');
    const log = await readLines(join(runDir, 'log.jsonl'));
    const rec = log.filter((l) => l.event === 'land.reconciled');
    assert.equal(rec.length, 1);
    assert.equal(rec[0].message,
      'Omega refused to repeat prover_land after the crash (effect unknown); crew checked git and SonarQube: merge already done, push already done, receipt written now');
    assert.ok(log.some((l) => l.message === 'Landed on staging abc1234'));
    const last = (await readJson(join(runDir, 'trace.json'))).filter((e) => e.kind === 'agent.message.sent').at(-1).data.message;
    assert.equal(last.intent, 'response');
    assert.deepEqual([last.from.id, last.to.id], ['prover', 'scout']);
    assert.equal(last.content.outcome, 'proven');

    const third = fakeDeps();
    assert.equal((await runOneFix({ config, deps: third.deps, runId: RUN_ID })).status, 'already-finished');
    assert.deepEqual(third.calls, []);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a failed reconcile is logged and the run stays resumable', async () => {
  const { config, runsDir, runDir } = await setup();
  try {
    const { deps } = fakeDeps();
    await crashInsideLand({ config, runDir, deps });
    const out = await runOneFix({ config, deps: { ...deps, async land() { throw new Error('git unreachable'); } }, runId: RUN_ID });
    assert.equal(out.status, 'failed');
    assert.ok(!existsSync(join(runDir, 'done.json')));
    const log = await readLines(join(runDir, 'log.jsonl'));
    assert.ok(log.some((l) => l.event === 'land.reconcile_failed' && /git unreachable/.test(l.message)));
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('isIndeterminateRefusal and describeWorkflowFailure read a failed workflow run', () => {
  const msg = 'Durable tool step tool-node-1 is started; its external effect is indeterminate, so Omega will not execute it again.';
  const out = { status: 'failed', output: { error: msg }, steps: [{ nodeId: 'prover_land', status: 'failed', error: msg }] };
  assert.equal(isIndeterminateRefusal(out, 'prover_land'), true);
  assert.equal(isIndeterminateRefusal(out), true);
  assert.equal(isIndeterminateRefusal(out, 'surgeon_fix'), false);
  assert.equal(isIndeterminateRefusal({ status: 'failed', output: { error: msg } }), true);
  assert.equal(isIndeterminateRefusal({ status: 'failed', steps: [{ nodeId: 'prover_land', status: 'failed', error: 'boom' }] }, 'prover_land'), false);
  assert.equal(isIndeterminateRefusal({ status: 'succeeded' }), false);
  assert.equal(isIndeterminateRefusal(undefined), false);
  assert.equal(describeWorkflowFailure({ status: 'failed', statusReason: 'aborted' }), 'aborted');
  assert.equal(describeWorkflowFailure({ status: 'failed' }), null);
});

test('surgeon trace events are kept even when the surgeon throws', async () => {
  const { config, runsDir } = await setup();
  try {
    const rd = openRunDir({ runsDir, runId: RUN_ID });
    rd.saveStep('scout_pick', { issue, source: 'mcp', candidates: 1 });
    const { deps } = fakeDeps({ surgeonImpl: () => { throw new Error('tirion exploded'); } });
    const { tools } = createOneFixWorkflow({ config, deps });
    await assert.rejects(tools.get('surgeon_fix').execute({ runId: RUN_ID }, {}), /tirion exploded/);
    assert.ok(rd.readTrace().some((e) => e.kind === 'subagent.started'));
    assert.equal(rd.readState().steps.surgeon_fix, undefined);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('surgeon_fix throws on infra failure so step is not recorded and retry calls Tirion again', async () => {
  const { config, runsDir } = await setup();
  try {
    const rd = openRunDir({ runsDir, runId: RUN_ID });
    rd.saveStep('scout_pick', { issue, source: 'mcp', candidates: 1 });
    const infraRes = { ok: false, reason: 'step_limit', infra: true, tirion: { status: 'incomplete', usd: 0.05 } };
    const { deps } = fakeDeps({ surgeonImpl: () => infraRes });
    const { tools } = createOneFixWorkflow({ config, deps });
    await assert.rejects(tools.get('surgeon_fix').execute({ runId: RUN_ID }, {}), (err) => {
      assert.equal(err.infra, true);
      assert.match(err.message, /step_limit/);
      return true;
    });
    assert.equal(rd.readState().steps.surgeon_fix, undefined);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});
