import { mkdirSync } from 'node:fs';
import {
  AgentWorkflowRunner,
  InMemoryTraceSink,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  createAgentInteractionEvent,
  createAgentMessage,
  createAgentTask,
  createContextLease,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
} from '@future-agi/omega-core';
import { scout as realScout } from '../crew/scout.js';
import { surgeon as realSurgeon } from '../crew/surgeon.js';
import { land as realLand, prove as realProve } from '../crew/prover.js';
import { interactionToTraceEvent, openRunDir } from '../run/run-dir.js';

export const WORKFLOW_ID = 'graveyard-shift-one-fix';
export const STEP_IDS = Object.freeze(['scout_pick', 'surgeon_fix', 'prover_prove', 'prover_land']);

export const ACTORS = Object.freeze({
  scout: Object.freeze({ id: 'scout', kind: 'agent', agentId: 'scout' }),
  surgeon: Object.freeze({ id: 'surgeon', kind: 'agent', agentId: 'surgeon' }),
  prover: Object.freeze({ id: 'prover', kind: 'agent', agentId: 'prover' }),
});

const STAGES = ['tests', 'mutation', 'sonar'];

function stageSummary(name, evidence) {
  if (!evidence) return '';
  if (name === 'tests') return `${evidence.passing ?? '?'} passing in ${evidence.seconds ?? '?'}s`;
  if (name === 'mutation') {
    const pct = typeof evidence.score === 'number' ? `${Math.round(evidence.score * 100)}%` : 'n/a';
    return `fake bugs killed ${evidence.killed ?? '?'}/${evidence.total ?? '?'} (score ${pct})`;
  }
  return `issue gone ${evidence.issueGone ?? '?'}, new issues ${evidence.newIssueCount ?? '?'}, gate ${evidence.gate ?? '?'}`;
}

/** Pass / FAIL / not run for each Prover stage of a verdict. */
export function stageResults(verdict) {
  const failedIdx = STAGES.indexOf(verdict.failedAt);
  return STAGES.map((name, idx) => {
    let result = 'pass';
    if (failedIdx === idx) result = 'fail';
    else if (failedIdx !== -1 && idx > failedIdx) result = 'not run';
    else if (!verdict.proven && failedIdx === -1) result = 'not run';
    return { stage: name, result, summary: stageSummary(name, verdict.evidence?.[name]) };
  });
}

/**
 * Builds the "one proven fix" workflow: scout_pick -> surgeon_fix -> prover_prove -> prover_land.
 * Each tool keeps its result in runs/<runId>/state.json and returns it on a repeat call.
 * @param {{config: ReturnType<import('../config.js').loadConfig>, deps?: {scout?: Function,
 *   surgeon?: Function, prove?: Function, land?: Function, sonarClient?: object, mcpReader?: object,
 *   token?: string, now?: () => Date, onLog?: (entry: object) => void}}} options
 */
export function createOneFixWorkflow({ config, deps = {} }) {
  const {
    scout = realScout,
    surgeon = realSurgeon,
    prove = realProve,
    land = realLand,
    sonarClient,
    mcpReader,
    token,
    now = () => new Date(),
    onLog,
  } = deps;
  const runDir = (runId) =>
    openRunDir({ runsDir: config.runsDir, runId, now, secrets: token ? [token] : [], onLog });

  const trace = (rd, kind, payload) =>
    rd.appendTrace([interactionToTraceEvent(createAgentInteractionEvent(kind, payload), rd.runId)]);

  const sendMessage = (rd, { from, to, intent, content, contentSummary, taskId }) => {
    const message = createAgentMessage({ from, to, intent, content, contentSummary, ...(taskId ? { taskId } : {}) });
    trace(rd, 'agent.message.sent', { message });
    return message;
  };

  async function scoutPick({ runId }) {
    const rd = runDir(runId);
    const saved = rd.readState().steps.scout_pick;
    if (saved) return saved;
    const picked = await scout({ config, mcpReader, sonarClient, ...(token ? { token } : {}) });
    const result = { issue: picked.issue ?? null, source: picked.source ?? null, candidates: picked.candidates ?? 0 };
    if (result.source === 'api') result.fallbackReason = picked.fallbackReason ?? 'unknown (no reason given)';
    rd.saveStep('scout_pick', result);
    if (result.source === 'api') {
      rd.log('scout', 'scout.fallback', `Scout used the Web API because: ${result.fallbackReason}`, {
        fallbackReason: result.fallbackReason,
      });
    }
    if (result.issue) {
      const { rule, file, line } = result.issue;
      rd.log('scout', 'scout.picked', `Scout picked ${rule} ${file}:${line} via ${result.source}`, {
        issue: result.issue, candidates: result.candidates,
      });
    } else {
      rd.log('scout', 'scout.none', `Scout found no issue to fix via ${result.source}`, { candidates: 0 });
    }
    return result;
  }

  async function surgeonFix({ runId }) {
    const rd = runDir(runId);
    const state = rd.readState();
    if (state.steps.surgeon_fix) return state.steps.surgeon_fix;
    const issue = state.steps.scout_pick?.issue;
    if (!issue) {
      const skipped = { skipped: true, reason: 'no issue picked' };
      rd.saveStep('surgeon_fix', skipped);
      rd.log('surgeon', 'surgeon.skipped', 'Surgeon skipped: no issue picked');
      return skipped;
    }

    const contextLease = createContextLease({
      issuer: ACTORS.scout,
      holder: ACTORS.surgeon,
      permissions: ['read', 'write_back'],
      refs: [{ kind: 'file', id: issue.file }],
    });
    trace(rd, 'agent.context_lease.created', { contextLease });
    const task = createAgentTask({
      from: ACTORS.scout,
      to: ACTORS.surgeon,
      objective: `Fix ${issue.rule} in ${issue.file}:${issue.line}: ${issue.message}`,
      status: 'accepted',
      contextLeaseIds: [contextLease.id],
    });
    trace(rd, 'agent.task.delegated', { task });
    rd.log('surgeon', 'surgeon.started', `Surgeon asked Tirion to fix ${issue.rule} ${issue.file}:${issue.line}`, {
      taskId: task.id, leaseId: contextLease.id,
    });

    const sink = new InMemoryTraceSink();
    let fix;
    try {
      fix = await surgeon({ issue, config, trace: sink });
    } finally {
      if (sink.events.length) rd.appendTrace(sink.events);
    }

    if (fix.ok) {
      sendMessage(rd, {
        from: ACTORS.surgeon,
        to: ACTORS.prover,
        intent: 'handoff',
        taskId: task.id,
        content: { branch: fix.branch, commit: fix.commit, file: fix.file, changedRange: fix.changedRange },
        contentSummary: `Fix for ${issue.rule} on ${fix.branch} at ${fix.commit}`,
      });
    } else {
      sendMessage(rd, {
        from: ACTORS.surgeon,
        to: ACTORS.scout,
        intent: 'response',
        taskId: task.id,
        content: { outcome: 'no fix', reason: fix.reason },
        contentSummary: `No fix: ${fix.reason}`,
      });
    }
    const result = { ...fix, taskId: task.id };
    rd.saveStep('surgeon_fix', result);
    if (fix.ok) {
      const t = fix.tirion ?? {};
      rd.log('surgeon', 'surgeon.fixed', `Surgeon committed ${fix.commit} on ${fix.branch} (${fix.linesChanged} lines, Tirion ${t.status ?? '?'}, ${t.seconds ?? '?'}s)`, {
        branch: fix.branch, commit: fix.commit, tirion: fix.tirion ?? null,
      });
    } else {
      rd.log('surgeon', 'surgeon.failed', `Surgeon gave up: ${fix.reason}`, { tirion: fix.tirion ?? null });
    }
    return result;
  }

  async function proverProve({ runId }) {
    const rd = runDir(runId);
    const state = rd.readState();
    if (state.steps.prover_prove) return state.steps.prover_prove;
    const issue = state.steps.scout_pick?.issue;
    const fix = state.steps.surgeon_fix;
    if (!issue || !fix?.ok) {
      const skipped = { skipped: true, reason: issue ? 'no fix to prove' : 'no issue picked' };
      rd.saveStep('prover_prove', skipped);
      rd.log('prover', 'prover.skipped', `Prover skipped: ${skipped.reason}`);
      return skipped;
    }
    const verdict = await prove({ fix, issue, config, sonarClient, ...(token ? { token } : {}) });
    rd.saveStep('prover_prove', verdict);
    for (const s of stageResults(verdict)) {
      const text = s.summary ? `: ${s.summary}` : '';
      rd.log('prover', `prover.${s.stage}`, `Prover ${s.stage} ${s.result}${text}`, {
        stage: s.stage, result: s.result, evidence: verdict.evidence?.[s.stage] ?? null,
      });
    }
    rd.log('prover', 'prover.verdict', verdict.proven ? 'Prover: proven' : `Prover: not proven (${verdict.failedAt}: ${verdict.reason})`, {
      proven: verdict.proven, failedAt: verdict.failedAt,
    });
    return verdict;
  }

  async function proverLand({ runId }) {
    const rd = runDir(runId);
    const state = rd.readState();
    if (state.steps.prover_land) return state.steps.prover_land;
    const issue = state.steps.scout_pick?.issue;
    const fix = state.steps.surgeon_fix;
    const verdict = state.steps.prover_prove;
    if (!issue || !fix?.ok || !verdict || verdict.skipped) {
      const skipped = { skipped: true, outcome: 'nothing to land', reason: verdict?.reason ?? fix?.reason ?? 'no issue picked' };
      rd.saveStep('prover_land', skipped);
      rd.log('prover', 'land.skipped', `Nothing to land: ${skipped.reason}`);
      return skipped;
    }
    const landing = await land({ verdict, fix, issue, config, sonarClient, ...(token ? { token } : {}) });
    const outcome = landing.landed ? 'proven' : 'refused';
    const failedAt = landing.landed ? null : (verdict.failedAt ?? 'merge');
    const reason = landing.landed || !verdict.proven ? verdict.reason : 'fast-forward merge into staging failed';
    sendMessage(rd, {
      from: ACTORS.prover,
      to: ACTORS.scout,
      intent: 'response',
      taskId: fix.taskId,
      content: { outcome, reason, failedAt, stagingCommit: landing.stagingCommit ?? null },
      contentSummary: landing.landed ? `Proven and landed: ${reason}` : `Refused at ${failedAt}: ${reason}`,
    });
    const result = { ...landing, outcome, failedAt, reason };
    rd.saveStep('prover_land', result);
    if (landing.landed) {
      rd.log('prover', 'land.landed', `Landed on staging ${landing.stagingCommit}`, { stagingCommit: landing.stagingCommit });
    } else {
      rd.log('prover', 'land.refused', `Refused: ${failedAt} ${reason}`, { failedAt, reason });
    }
    return result;
  }

  const logged = (name, role, fn) => async (args) => {
    try {
      return await fn(args);
    } catch (err) {
      runDir(args.runId).log(role, 'step.error', `${name} failed: ${err?.message ?? err}`, { step: name });
      throw err;
    }
  };

  const tools = new ToolRegistry();
  const defs = [
    ['scout_pick', 'scout', 'Scout picks one open SonarQube issue to fix.', scoutPick, true],
    ['surgeon_fix', 'surgeon', 'Surgeon has Tirion fix the picked issue on a fix branch.', surgeonFix, false],
    ['prover_prove', 'prover', 'Prover runs tests, mutation testing and SonarQube on the fix.', proverProve, false],
    ['prover_land', 'prover', 'Prover lands a proven fix on staging or records the refusal.', proverLand, false],
  ];
  for (const [name, role, description, fn, idempotent] of defs) {
    tools.register(tool({
      name,
      description,
      inputSchema: { runId: 'string' },
      ...(idempotent ? { annotations: { idempotent: true } } : {}),
      execute: logged(name, role, fn),
    }));
  }

  const workflow = defineWorkflow({
    id: WORKFLOW_ID,
    name: 'Graveyard Shift: one proven fix',
    steps: [
      inputStep(),
      ...STEP_IDS.map((id) => toolStep(id, id, { arguments: { runId: '{{input.runId}}' } })),
      outputStep('final', { inputFrom: `nodes.${STEP_IDS.at(-1)}.content` }),
    ],
  }).workflow;

  return { workflow, tools };
}

/**
 * Runs (or resumes) the one-fix workflow for one run id.
 * Fresh when checkpoint.json is missing, resumed from it when done.json is missing, a no-op when done.json exists.
 * The caller should set OMEGA_TOOL_JOURNAL_DIR to runs/<runId>/journal before calling.
 * @returns {Promise<{status: 'already-finished'|'finished'|'failed', resumed: boolean, runId: string,
 *   state: object, workflowStatus?: string}>}
 */
export async function runOneFix({ config, deps = {}, runId }) {
  const { now = () => new Date(), onLog, token } = deps;
  const rd = openRunDir({ runsDir: config.runsDir, runId, now, secrets: token ? [token] : [], onLog });
  if (rd.isDone()) {
    return { status: 'already-finished', resumed: false, runId, state: rd.readState(), done: rd.readDone() };
  }
  mkdirSync(rd.paths.dir, { recursive: true });
  const saved = rd.readCheckpoint();
  const { workflow, tools } = createOneFixWorkflow({ config, deps });
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry() });
  const onEvent = (event) => {
    if (event.kind === 'workflow.checkpointed' && event.checkpoint) {
      rd.writeCheckpoint({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint });
    }
  };
  const runner = new AgentWorkflowRunner({ runtime, agents: [], onEvent });
  const input = { input: { runId } };

  let out;
  if (saved?.checkpoint) {
    rd.log('crew', 'run.resumed', `Resuming run ${runId} from checkpoint ${saved.checkpoint.id ?? '?'}`, {
      workflowRunId: saved.workflowRunId,
    });
    out = await runner.resume(workflow, input, { checkpoint: saved.checkpoint, runId: saved.workflowRunId });
  } else {
    rd.log('crew', 'run.started', `Starting run ${runId}`);
    out = await runner.run(workflow, input);
  }

  const state = rd.readState();
  const finished = out.status === 'succeeded' || Boolean(state.steps.prover_land);
  if (!finished) {
    const reason = out.statusReason ?? out.status;
    rd.log('crew', 'run.failed', `Run ${runId} stopped (${reason}); run again to resume`, { workflowStatus: out.status });
    return { status: 'failed', resumed: Boolean(saved), runId, state, workflowStatus: out.status };
  }
  const outcome = state.steps.prover_land?.outcome ?? 'nothing to land';
  rd.writeDone({ workflowRunId: out.id, workflowStatus: out.status, outcome });
  rd.log('crew', 'run.finished', `Run ${runId} finished: ${outcome}`, { outcome });
  return { status: 'finished', resumed: Boolean(saved), runId, state, workflowStatus: out.status };
}
