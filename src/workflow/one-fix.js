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
import { openCrewMemory } from '../crew/memory.js';
import { interactionToTraceEvent, openRunDir } from '../run/run-dir.js';

export const WORKFLOW_ID = 'graveyard-shift-one-fix';
export const STEP_IDS = Object.freeze(['scout_pick', 'surgeon_fix', 'prover_prove', 'prover_land']);

export const ACTORS = Object.freeze({
  scout: Object.freeze({ id: 'scout', kind: 'agent', agentId: 'scout' }),
  surgeon: Object.freeze({ id: 'surgeon', kind: 'agent', agentId: 'surgeon' }),
  prover: Object.freeze({ id: 'prover', kind: 'agent', agentId: 'prover' }),
});

const STAGES = ['tests', 'mutation', 'sonar'];

// Omega's refusal to run a journaled (started or failed) non-idempotent tool step again, matched as Omega's own
// runs.js matches it (INDETERMINATE_JOURNAL_STEP). On a workflow run it is the failed step's `error` and `output.error`.
const INDETERMINATE_REFUSAL =
  /^Durable tool step .+ is [a-z_]+; its external effect is indeterminate, so Omega will not execute it again\.$/s;

/** The error text of a failed workflow run: the failed step's error, else output.error, else statusReason. */
export function describeWorkflowFailure(out, stepId) {
  const steps = Array.isArray(out?.steps) ? out.steps : [];
  const step = steps.findLast((s) => s?.status === 'failed' && (stepId === undefined || s.nodeId === stepId));
  if (typeof step?.error === 'string') return step.error;
  if (stepId !== undefined && step === undefined) return null;
  const error = out?.output?.error;
  if (typeof error === 'string') return error;
  return out?.statusReason ?? null;
}

/**
 * True when a workflow run failed because Omega refused to execute a tool step again after a crash
 * (its journal holds a started/failed record, so the external effect is indeterminate).
 * With stepId, only a refusal of that step counts.
 */
export function isIndeterminateRefusal(out, stepId) {
  if (!out || out.status === 'succeeded') return false;
  const text = describeWorkflowFailure(out, stepId);
  return typeof text === 'string' && INDETERMINATE_REFUSAL.test(text);
}

function landingSummary(skipped, config) {
  const s = skipped ?? {};
  const merge = s.merge === null || s.merge === undefined ? 'no merge needed' : `merge ${s.merge ? 'already done' : 'done now'}`;
  let push = `push ${s.push ? 'already done' : 'done now'}`;
  if (s.push === null || s.push === undefined) push = config.pushStaging ? 'no push needed' : 'push off';
  const receipt = s.receipt ? 'receipt already written' : 'receipt written now';
  return `${merge}, ${push}, ${receipt}`;
}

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
 *   token?: string, exclude?: string[], now?: () => Date, onLog?: (entry: object) => void,
 *   observe?: (args: {issue: object, runId: string, rd: object, state: object}) => Promise<object>|object}, rerunProof?: boolean}} options
 *   deps.exclude: issue keys Scout must not pick (refused or already tried this shift).
 *   rerunProof: this is a resumed run that had a fix but no proof yet, so prover_prove logs "prover.rerun".
 */
export function createOneFixWorkflow({ config, deps = {}, rerunProof = false }) {
  const {
    scout = realScout,
    surgeon = realSurgeon,
    prove = realProve,
    land = realLand,
    git,
    sonarClient,
    mcpReader,
    token,
    afterPush,
    afterSurgeon,
    exclude = [],
    now = () => new Date(),
    onLog,
    observe,
    adaptiveOrder,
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
    const picked = await scout({ config, mcpReader, sonarClient, exclude, adaptiveOrder, ...(token ? { token } : {}) });
    const result = {
      issue: picked.issue ?? null,
      source: picked.source ?? null,
      candidates: picked.candidates ?? 0,
      totalChecked: picked.totalChecked ?? 0,
      recalledMemories: picked.recalledMemories ?? 0,
      memoryPicks: picked.memoryPicks ?? 0,
      ...(picked.schedulerPlan ? { schedulerPlan: picked.schedulerPlan } : {}),
      sourceRevision: picked.sourceRevision ?? config.sourceRevision ?? null,
      policyKey: picked.policyKey ?? config.policyKey ?? null,
      target: config.currentTarget?.name ?? config.name ?? (config.targets?.[0]?.name ?? 'validator.js'),
      ...(picked.untested ? { untested: true } : {}),
      ...(picked.coverage ? { coverage: picked.coverage } : {}),
      ...(picked.coverageReason ? { coverageReason: picked.coverageReason } : {}),
      ...(picked.coverageEvidence ? { coverageEvidence: picked.coverageEvidence } : {}),
    };
    if (result.source === 'api') result.fallbackReason = picked.fallbackReason ?? 'unknown (no reason given)';
    rd.saveStep('scout_pick', result);
    if (result.recalledMemories !== undefined) {
      rd.log('scout', 'scout.memory', `Recalled ${result.recalledMemories} memories for ${result.memoryPicks} picks`, {
        recalled: result.recalledMemories,
        picks: result.memoryPicks,
      });
    }
    if (result.coverage === 'unavailable') {
      rd.log('scout', 'scout.coverage_unavailable', `Scout coverage unavailable for ${result.target}: ${result.coverageReason}`, {
        target: result.target,
        reason: result.coverageReason,
      });
    }
    if (result.source === 'api') {
      rd.log('scout', 'scout.fallback', `Scout used the Web API because: ${result.fallbackReason}`, {
        fallbackReason: result.fallbackReason,
      });
    }
    if (result.issue) {
      const { rule, file, line } = result.issue;
      if (result.untested) {
        rd.log('scout', 'scout.picked_untested', `Scout picked ${rule} ${file}:${line} on untested line (refusing before Tirion call)`, {
          issue: result.issue, candidates: result.candidates,
        });
      } else {
        rd.log('scout', 'scout.picked', `Scout picked ${rule} ${file}:${line} via ${result.source}`, {
          issue: result.issue, candidates: result.candidates,
        });
      }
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
    const untested = state.steps.scout_pick?.untested;
    if (!issue) {
      const skipped = { skipped: true, reason: 'no issue picked' };
      rd.saveStep('surgeon_fix', skipped);
      rd.log('surgeon', 'surgeon.skipped', 'Surgeon skipped: no issue picked');
      return skipped;
    }

    // Observation is deliberately outside the workflow's eligibility and ordering decisions.
    // Saving it as a step makes a resumed run log neither a second decision nor a second count.
    if (observe) {
      const savedObservation = state.steps.adaptive_observation;
      if (!savedObservation) {
        // Adaptive Scout is observational only. Corrupt history or an unavailable observation
        // sink must not prevent the Surgeon from receiving the issue.
        try {
          const observation = await observe({ issue, runId, rd, state });
          if (observation) {
            try { rd.saveStep('adaptive_observation', observation); } catch { /* non-blocking telemetry */ }
          }
        } catch {
          // Deliberately continue to Surgeon; observation has no scheduling authority.
        }
      }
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

    if (untested) {
      const refusalReason = `SonarQube coverage shows line ${issue.line} of ${issue.file} is not run by any test; not touching it`;
      rd.log('surgeon', 'surgeon.skipped', `Surgeon skipped: ${refusalReason}`);
      sendMessage(rd, {
        from: ACTORS.surgeon,
        to: ACTORS.scout,
        intent: 'response',
        taskId: task.id,
        content: { outcome: 'no fix', reason: refusalReason },
        contentSummary: `No fix: ${refusalReason}`,
      });
      const result = { skipped: true, ok: false, reason: refusalReason, taskId: task.id };
      rd.saveStep('surgeon_fix', result);
      return result;
    }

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

    if (!fix.ok && typeof fix.reason === 'string' && (fix.reason === 'Tirion changed nothing' || fix.reason.startsWith('no hunks found for ')) && config.shiftAttempt === 1 && !fix.infra) {
      rd.log('surgeon', 'surgeon.failed', `Surgeon gave up: ${fix.reason}`, { tirion: fix.tirion ?? null });
      throw new Error(`Correctable patch: ${fix.reason}`);
    }

    const quotaFailure = !fix.ok && typeof fix.reason === 'string' && fix.reason.includes('no model available');
    if (fix.tirion?.calls > 0 && !fix.reused) {
      const stateAfterTirion = rd.readState();
      stateAfterTirion.tirionAttempts = [...(stateAfterTirion.tirionAttempts ?? []), ...(fix.tirion.attempts ?? [{ usd: fix.tirion.usd, provider: fix.tirion.providerRole, model: fix.tirion.model }])];
      rd.saveState(stateAfterTirion);
    }

    if (!fix.ok && fix.infra && !quotaFailure) {
      const diagnostic = fix.evidence?.diagnostic ?? null;
      rd.log('surgeon', 'surgeon.failed', `Surgeon gave up: ${fix.reason}${diagnostic ? ` (diagnostic: ${diagnostic})` : ''}`, { tirion: fix.tirion ?? null, diagnostic });
      const err = new Error(fix.reason || 'Surgeon infrastructure failure');
      err.infra = true;
      err.tirion = fix.tirion ?? null;
      throw err;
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
    await afterSurgeon?.({ fix: result, issue, runId, rd });
    if (fix.ok && fix.reused) {
      rd.log('surgeon', 'surgeon.reused', `Fix already done (${fix.commit}), not calling Tirion again`, {
        branch: fix.branch, commit: fix.commit,
      });
    } else if (fix.ok) {
      const t = fix.tirion ?? {};
      rd.log('surgeon', 'surgeon.fixed', `Surgeon committed ${fix.commit} on ${fix.branch} (${fix.linesChanged} lines, Tirion ${t.status ?? '?'}, ${t.seconds ?? '?'}s)`, {
        branch: fix.branch, commit: fix.commit, tirion: fix.tirion ?? null,
      });
    } else {
      const diagnostic = fix.evidence?.diagnostic;
      rd.log('surgeon', 'surgeon.failed', `Surgeon gave up: ${fix.reason}${diagnostic ? ` (diagnostic: ${diagnostic})` : ''}`, { tirion: fix.tirion ?? null, diagnostic: diagnostic ?? null });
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
    if (rerunProof) rd.log('prover', 'prover.rerun', 'Re-running the proof only', { commit: fix.commit });
    const verdict = await prove({ fix, issue, config, sonarClient, now: config.now ?? now, ...(token ? { token } : {}) });
    if (verdict.infra) {
      rd.log('prover', 'prover.infra_error', `Prover infra error (${verdict.failedAt}: ${verdict.reason})`, {
        failedAt: verdict.failedAt, reason: verdict.reason,
      });
      throw new Error(`Prover infrastructure failure: ${verdict.reason}`);
    }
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
    return landAndRecord(rd, state);
  }

  /** Lands (check-first) and records prover_land; `reconciled` marks a landing finished outside Omega after a crash. */
  async function landAndRecord(rd, state, { reconciled = false } = {}) {
    const issue = state.steps.scout_pick?.issue;
    const untested = state.steps.scout_pick?.untested;
    const fix = state.steps.surgeon_fix;
    const verdict = state.steps.prover_prove;
    if (untested) {
      const reason = `SonarQube coverage shows line ${issue.line} of ${issue.file} is not run by any test; not touching it`;
      sendMessage(rd, {
        from: ACTORS.prover,
        to: ACTORS.scout,
        intent: 'response',
        taskId: fix?.taskId ?? null,
        content: { outcome: 'refused', reason, failedAt: 'scout', stagingCommit: null },
        contentSummary: `Refused at scout: ${reason}`,
      });
      const result = { landed: false, outcome: 'refused', failedAt: 'scout', reason };
      rd.saveStep('prover_land', result);
      rd.log('prover', 'land.refused', `Refused: scout ${reason}`, { failedAt: 'scout', reason });
      return result;
    }
    if (!issue || !fix?.ok || !verdict || verdict.skipped) {
      const skipped = { skipped: true, outcome: 'nothing to land', reason: verdict?.reason ?? fix?.reason ?? 'no issue picked' };
      rd.saveStep('prover_land', skipped);
      rd.log('prover', 'land.skipped', `Nothing to land: ${skipped.reason}`);
      return skipped;
    }
    const landing = await land({ verdict, fix, issue, config, sonarClient, git, afterPush, onLog: (event, message, details) => rd.log('prover', event, message, details), ...(token ? { token } : {}) });
    const outcome = landing.landed ? 'proven' : 'refused';
    const failedAt = landing.landed ? null : (verdict.failedAt ?? 'merge');
    const reason = landing.landed || !verdict.proven ? verdict.reason : (landing.refusal ?? 'fast-forward merge into staging failed');
    sendMessage(rd, {
      from: ACTORS.prover,
      to: ACTORS.scout,
      intent: 'response',
      taskId: fix.taskId,
      content: { outcome, reason, failedAt, stagingCommit: landing.stagingCommit ?? null },
      contentSummary: landing.landed ? `Proven and landed: ${reason}` : `Refused at ${failedAt}: ${reason}`,
    });
    const result = { ...landing, outcome, failedAt, reason, ...(reconciled ? { reconciled: true } : {}) };
    rd.saveStep('prover_land', result);
    if (reconciled) {
      rd.log('crew', 'land.reconciled',
        `Omega refused to repeat prover_land after the crash (effect unknown); crew checked git and SonarQube: ${landingSummary(landing.skipped, config)}`,
        { skipped: landing.skipped ?? null, landed: landing.landed });
    }
    if (landing.landed) {
      rd.log('prover', 'land.landed', `Landed on staging ${landing.stagingCommit}`, { stagingCommit: landing.stagingCommit });
      logStagingConfirm(rd, issue, landing.stagingConfirm);
    } else {
      rd.log('prover', 'land.refused', `Refused: ${failedAt} ${reason}`, { failedAt, reason });
    }
    return result;
  }

  function logStagingConfirm(rd, issue, confirm) {
    if (!confirm) return;
    const where = `${issue.rule} ${issue.file}:${issue.line}`;
    if (confirm.issueClosed === true) {
      rd.log('prover', 'land.confirmed', `SonarQube confirms ${where} is closed on staging (${confirm.seconds}s)`, {
        stagingConfirm: confirm,
      });
    } else {
      const reason = confirm.reason ?? 'unknown';
      rd.log('prover', 'land.unconfirmed', `SonarQube did not confirm ${where} is closed on staging: ${reason}`, {
        stagingConfirm: confirm, reason,
      });
    }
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
    ['surgeon_fix', 'surgeon', 'Surgeon has Tirion fix the picked issue on a fix branch.', surgeonFix, true],
    ['prover_prove', 'prover', 'Prover runs tests, mutation testing and SonarQube on the fix.', proverProve, true],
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

  /** Finishes prover_land outside Omega after Omega refused to repeat it; check-first, so nothing is done twice. */
  async function reconcileLand({ runId }) {
    const rd = runDir(runId);
    const state = rd.readState();
    if (state.steps.prover_land) return state.steps.prover_land;
    return landAndRecord(rd, state, { reconciled: true });
  }

  return { workflow, tools, reconcileLand };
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
  const before = rd.readState().steps;
  const rerunProof = Boolean(saved?.checkpoint && before.surgeon_fix && !before.prover_prove);
  const { workflow, tools, reconcileLand } = createOneFixWorkflow({ config, deps, rerunProof });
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

  let state = rd.readState();
  if (out.status !== 'succeeded' && state.steps.prover_prove && !state.steps.prover_land &&
      isIndeterminateRefusal(out, 'prover_land')) {
    try {
      await reconcileLand({ runId });
    } catch (err) {
      rd.log('crew', 'land.reconcile_failed', `Could not finish prover_land after the crash: ${err?.message ?? err}`);
    }
    state = rd.readState();
  }
  const finished = out.status === 'succeeded' || Boolean(state.steps.prover_land);
  if (!finished) {
    const reason = describeWorkflowFailure(out) ?? out.statusReason ?? out.status;
    rd.log('crew', 'run.failed', `Run ${runId} stopped (${reason}); run again to resume`, { workflowStatus: out.status });
    return { status: 'failed', resumed: Boolean(saved), runId, state, workflowStatus: out.status, error: reason };
  }
  try {
    const crewMem = await openCrewMemory({ config });
    const written = await crewMem.writeMemoriesFromFixState(state, {
      shiftId: config.shiftId,
      fixId: runId,
      sourceRevision: config.sourceRevision ?? null,
      policyKey: config.policyKey ?? null,
    });
    for (const m of written) {
      rd.log('crew', 'memory.written', `Crew memory written: ${m.content}`, {
        id: m.id,
        kind: m.metadata?.kind,
        file: m.metadata?.file,
        target: m.metadata?.target,
      });
    }
  } catch {
    // skip memory write failure
  }
  const outcome = state.steps.prover_land?.outcome ?? 'nothing to land';
  rd.writeDone({ workflowRunId: out.id, workflowStatus: out.status, outcome });
  rd.log('crew', 'run.finished', `Run ${runId} finished: ${outcome}`, { outcome });
  return { status: 'finished', resumed: Boolean(saved), runId, state, workflowStatus: out.status };
}
