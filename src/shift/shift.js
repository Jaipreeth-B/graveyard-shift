import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultGit, surgeon as realSurgeon } from '../crew/surgeon.js';
import { spawnExec as realSpawnExec } from '../crew/prover.js';
import { runScan as realRunScan } from '../sonar/scan.js';
import { assertRunId, istIso, openRunDir, writeAtomicDurable } from '../run/run-dir.js';
import { runOneFix as realRunOneFix, STEP_IDS } from '../workflow/one-fix.js';
import { writeShiftReport } from '../report/report.js';
import { addRefusal, readJsonFile, readRefuseList, writeJsonFileAtomic } from './refuse-list.js';
import { excludedKeys, loadForecast, retryKeys } from './forecast.js';
import { openCrewMemory } from '../crew/memory.js';
import { policyKeyFor, sourceRevisionFor } from '../config.js';
import { failureSummary, runDrill as realRunDrill } from '../drill/drill.js';
import { fullProofDuration, projectProofTiming, REPORT_RESERVE_SECONDS } from './proof-timing.js';
import { isPidAlive } from './process-identity.js';
import { isConnectionError, waitForConnection } from './connection.js';

export const DEFAULT_OPTIONS = Object.freeze({ hours: 6.5, maxFixes: null, retryRefused: false, stagingScan: true, drill: 'full' });
export const MAX_CREW_ERRORS_IN_A_ROW = 3;
const FIX_FOLDER = /^fix-(\d+)$/;

export function configForTarget(config, target) {
  if (!target) return config;
  return {
    ...config,
    targetProjectKey: target.key,
    targetDir: target.dir,
    stagingBranch: target.stagingBranch,
    targetRepo: target.repo,
    targetMainBranch: target.mainBranch,
    strykerConfigPath: target.strykerConfigPath,
    targetTestCommand: target.testCommand,
    coverageCommand: target.coverageCommand,
    sonarSources: target.sonarSources ?? 'src',
    sonarTests: target.sonarTests ?? 'test',
    allowedPaths: target.allowedPaths,
    allowedRules: target.allowedRules,
    ...(target.maxMutateLines !== undefined ? { maxMutateLines: target.maxMutateLines } : {}),
    ...(target.priorRefusalKeys !== undefined ? { priorRefusalKeys: target.priorRefusalKeys } : {}),
    currentTarget: target,
  };
}

/** Thrown when a live crew already holds the shift lock. */
export class ShiftLockedError extends Error {
  constructor(pid) {
    super(`another crew is working on this shift (pid ${pid})`);
    this.name = 'ShiftLockedError';
    this.pid = pid;
  }
}

/** fix-01, fix-02, ... */
export function fixId(n) {
  return `fix-${String(n).padStart(2, '0')}`;
}

/** True when a process with this pid exists and, when requested, is this shift's worker. */
export { isPidAlive };

function fixFolders(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && FIX_FOLDER.test(e.name))
    .map((e) => Number(FIX_FOLDER.exec(e.name)[1]))
    .sort((a, b) => a - b);
}

/** Counts from a ledger: proven, refused, crew errors and fixes tried. */
export function countLedger(ledger) {
  const allFixes = ledger.fixes ?? [];
  const fixes = allFixes.filter((f) => f.outcome !== 'nothing to land' && (f.issueKey || f.issue || f.outcome === 'proven' || f.outcome === 'refused' || f.outcome === 'crew_error' || f.outcome === 'crew error'));
  const tried = fixes.length;
  const proven = fixes.filter((f) => f.outcome === 'proven').length;
  const refused = fixes.filter((f) => f.outcome === 'refused').length;
  const crewErrorFixes = fixes.filter((f) => f.outcome === 'crew_error' || f.outcome === 'crew error' || f.crewError).length;
  return { tried, proven, refused, crewErrorFixes, crewErrors: ledger.crewErrors ?? 0, fixes: tried };
}

function resetWorkspace(git, config) {
  let mergeHead = null;
  try {
    mergeHead = String(git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], config.targetDir) ?? '').trim() || null;
  } catch {
    mergeHead = null;
  }
  if (mergeHead) git(['merge', '--abort'], config.targetDir);
  git(['reset', '--hard'], config.targetDir);
  git(['clean', '-fd'], config.targetDir);
  git(['checkout', config.stagingBranch], config.targetDir);
}

function lastFinishedStep(steps) {
  return STEP_IDS.filter((id) => steps?.[id] !== undefined).at(-1) ?? null;
}

/** What a finished fix run means for the shift: outcome, reason and where it failed. */
function classify(state) {
  const steps = state?.steps ?? {};
  const issue = steps.scout_pick?.issue ?? null;
  const landing = steps.prover_land;
  if (!issue) return { issue: null, outcome: 'nothing to land', reason: 'no issues left', failedAt: null };
  if (landing?.outcome === 'proven') {
    return { issue, outcome: 'proven', reason: landing.reason ?? 'proven and landed', failedAt: null };
  }
  if (landing?.outcome === 'refused') {
    return { issue, outcome: 'refused', reason: landing.reason ?? 'refused', failedAt: landing.failedAt ?? null };
  }
  const fix = steps.surgeon_fix;
  if (fix && !fix.ok) {
    if (fix.infra) {
      return { issue, outcome: 'crew_error', reason: `crew error: ${fix.reason ?? 'no reason given'}`, failedAt: 'surgeon', crewError: true };
    }
    return { issue, outcome: 'refused', reason: `Surgeon gave up: ${fix.reason ?? 'no reason given'}`, failedAt: 'surgeon' };
  }
  return { issue, outcome: 'refused', reason: landing?.reason ?? 'nothing to land', failedAt: landing?.failedAt ?? null };
}

/**
 * Mutation scope/score/mutant count and the staging confirmation of a fix run, only the ones that are known,
 * so the shift report can use them.
 */
export function proofFacts(state) {
  const steps = state?.steps ?? {};
  const mutation = steps.prover_prove?.evidence?.mutation;
  const confirmed = steps.prover_land?.stagingConfirm?.issueClosed;
  const facts = {};
  if (mutation?.scope) facts.mutationScope = mutation.scope;
  if (typeof mutation?.score === 'number') facts.mutationScore = mutation.score;
  if (typeof mutation?.total === 'number') facts.mutants = mutation.total;
  if (typeof confirmed === 'boolean') facts.stagingConfirmed = confirmed;
  return facts;
}

function savedMutationRange(state) {
  const mutation = state?.steps?.prover_prove?.evidence?.mutation;
  const text = mutation?.mutate ?? mutation?.range ?? mutation?.changedRange;
  if (typeof text !== 'string') return null;
  const match = /^(.*):(\d+)(?:-(\d+))?$/.exec(text.replaceAll('\\', '/'));
  if (!match || !match[1]) return null;
  const start = Number(match[2]);
  const end = Number(match[3] ?? match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) return null;
  return { file: match[1], start, end };
}

function safeReadJson(path) {
  try {
    return readJsonFile(path, null);
  } catch {
    return null;
  }
}

function fixSequence(name) {
  const match = FIX_FOLDER.exec(name);
  return match ? Number(match[1]) : null;
}

function completedMutationHistory(runsDir, { onlyShift = null, excludeShift = null } = {}) {
  const records = [];
  if (!runsDir || !existsSync(runsDir)) return records;
  let shiftEntries;
  try {
    shiftEntries = readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return records;
  }
  for (const shiftEntry of shiftEntries) {
    if (!shiftEntry.isDirectory() || (onlyShift && shiftEntry.name !== onlyShift) || shiftEntry.name === excludeShift) continue;
    const shiftDir = join(runsDir, shiftEntry.name);
    const ledger = safeReadJson(join(shiftDir, 'shift.json'));
    const startedAt = ledger?.startedAt;
    if (!Array.isArray(ledger?.fixes) || !Number.isFinite(Date.parse(startedAt))) continue;
    let fixEntries;
    try {
      fixEntries = readdirSync(shiftDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const fixEntry of fixEntries) {
      const sequence = fixSequence(fixEntry.name);
      if (!fixEntry.isDirectory() || sequence === null) continue;
      const fixDir = join(shiftDir, fixEntry.name);
      if (!existsSync(join(fixDir, 'done.json'))) continue;
      const state = safeReadJson(join(fixDir, 'state.json'));
      const issue = state?.steps?.scout_pick?.issue;
      const ledgerFix = ledger.fixes.find((f) => f?.runId === fixEntry.name);
      const target = state?.target ?? state?.steps?.scout_pick?.target ?? ledgerFix?.target ?? null;
      const landing = state?.steps?.prover_land;
      if (!issue || typeof issue.file !== 'string' || !issue.file || typeof target !== 'string' || !target ||
          !landing || !['proven', 'refused'].includes(landing.outcome)) continue;
      const verdict = state?.steps?.prover_prove;
      records.push({
        target, file: issue.file.replaceAll('\\', '/'), range: savedMutationRange(state),
        refusedMutation: landing.outcome === 'refused' && landing.failedAt === 'mutation',
        landed: landing.outcome === 'proven',
        proofSeconds: fullProofDuration(verdict),
        proofComplete: Boolean(verdict && verdict.evidence?.tests && verdict.evidence?.mutation && verdict.evidence?.sonar && fullProofDuration(verdict) !== null),
        shiftId: shiftEntry.name, startedAt, sequence,
      });
    }
  }
  return records.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.sequence - b.sequence);
}

function beforeSequence(before) {
  if (before && typeof before === 'object') return { startedAt: before.startedAt, sequence: before.sequence };
  const match = /^(.*)\/(?:fix-)?(\d+)$/.exec(String(before ?? ''));
  return match ? { startedAt: match[1], sequence: Number(match[2]) } : null;
}

function isBefore(record, before) {
  const boundary = beforeSequence(before);
  if (!boundary) return true;
  return Date.parse(record.startedAt) < Date.parse(boundary.startedAt) ||
    (record.startedAt === boundary.startedAt && record.sequence < boundary.sequence);
}

/**
 * Observation-only historical simulation: three post-landing mutation refusals for the exact target/file
 * whose saved method ranges contain the incoming line produce a would-defer decision.
 */
export function adaptiveScoutObservation({ runsDir, issue, history = null, now = new Date(), deadline = null, before = null }) {
  const target = issue?.target ?? issue?.targetName ?? null;
  const file = typeof issue?.file === 'string' ? issue.file.replaceAll('\\', '/') : null;
  const line = Number(issue?.line);
  const usableLine = Number.isSafeInteger(line) && line >= 1;
  const records = history ?? completedMutationHistory(runsDir);
  const matching = records.filter((r) => r.target === target && r.file === file && isBefore(r, before));
  let lastLanding = -1;
  matching.forEach((r, i) => { if (r.landed) lastLanding = i; });
  const prior = usableLine ? matching.slice(lastLanding + 1).filter((r) => r.refusedMutation && r.range?.file === file && line >= r.range.start && line <= r.range.end) : [];
  const remaining = deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - now.getTime()) / 1000)) : null;
  const timing = projectProofTiming({ records, target, remainingSeconds: remaining });
  return {
    observational: true,
    historicalSimulationOnly: true,
    decision: prior.length >= 3 ? 'would-defer' : 'no-defer',
    wouldDefer: prior.length >= 3,
    target, file, line,
    priorMutationRefusals: prior.length,
    estimatedRemainingSeconds: remaining,
    ...timing,
  };
}

/**
 * Runs (or resumes) one night shift: many crash-safe fixes in <runsDir>/<shiftId>/fix-NN, a ledger (shift.json),
 * a shared refuse-list, a pid lock and a deadline fixed at the first start.
 * @param {{config: object, deps?: {runOneFix?: Function, scan?: Function, git?: Function, now?: () => Date,
 *   onLog?: Function, token?: string, sonarClient?: object, sonarIsUp?: () => Promise<boolean>, sleep?: (ms: number) => Promise<void>, mcpReader?: object, pid?: number,
 *   isPidAlive?: (pid: number) => boolean, report?: Function|false, gh?: Function, runOmega?: Function}, shiftId: string,
 *   options?: {hours?: number, maxFixes?: number|null, retryRefused?: boolean, stagingScan?: boolean}}} args
 *   Other deps are passed through to runOneFix (scout, surgeon, prove, land, ...).
 *   After clock-out the morning report is built (deps.report, default writeShiftReport; false turns it off).
 * @returns {Promise<{status: 'finished'|'already-finished', counts: object, stopReason: string}>}
 */
export async function runShift({ config, deps = {}, shiftId, options = {} }) {
  const {
    runOneFix = realRunOneFix,
    scan = realRunScan,
    exec = realSpawnExec,
    git = defaultGit(config),
    now = () => new Date(),
    onLog,
    token,
    sonarClient,
    sonarIsUp,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    pid = process.pid,
    isPidAlive: alive = isPidAlive,
    report = writeShiftReport,
    gh,
    runOmega,
  } = deps;
  const shift = openRunDir({ runsDir: config.runsDir, runId: assertRunId(shiftId), now, secrets: token ? [token] : [], onLog });
  const dir = shift.paths.dir;
  if (shift.isDone()) {
    const done = shift.readDone();
    return { status: 'already-finished', counts: done?.counts ?? null, stopReason: done?.stopReason ?? null };
  }
  mkdirSync(dir, { recursive: true });
  const forecastPath = join(dir, 'forecast.json');
  const sharedForecastPath = join(config.runsDir, 'forecast.json');
  const log = (event, message, details) => shift.log('shift', event, message, details);

  // Lock: one crew per shift.
  const lockPath = join(dir, 'lock');
  if (existsSync(lockPath)) {
    const holder = Number.parseInt(readFileSync(lockPath, 'utf8').trim(), 10);
    if (holder !== pid && alive(holder, 'bin/shift.js', shiftId)) throw new ShiftLockedError(holder);
    if (holder !== pid) {
      log('shift.stale_lock', `Previous crew (pid ${Number.isNaN(holder) ? '?' : holder}) stopped without clocking out; taking over`, {
        stalePid: Number.isNaN(holder) ? null : holder,
      });
    }
  }
  writeFileSync(lockPath, `${pid}\n`);

  // Ledger: the deadline is fixed at the first start and never moves.
  const ledgerPath = join(dir, 'shift.json');
  const saveLedger = () => writeJsonFileAtomic(ledgerPath, ledger);
  let ledger = readJsonFile(ledgerPath, null);
  const inLedger = (runId) => ledger.fixes.some((f) => f.runId === runId);
  if (ledger) {
    const folders = fixFolders(dir);
    const last = folders.at(-1);
    const pendingId = last !== undefined && !inLedger(fixId(last)) ? fixId(last) : null;
    let message = 'Restarted after a crash: no fix was in progress';
    if (pendingId) {
      const steps = openRunDir({ runsDir: dir, runId: pendingId }).readState().steps;
      const step = lastFinishedStep(steps);
      message = step
        ? `Restarted after a crash: ${pendingId} had finished ${step}; finished steps will not run again`
        : `Restarted after a crash: ${pendingId} had finished no steps yet; it starts from its first step`;
    }
    log('shift.resumed', message, { fix: pendingId, deadline: ledger.deadline });
  } else {
    try {
      if (!existsSync(forecastPath) && existsSync(sharedForecastPath)) {
        writeAtomicDurable(forecastPath, readFileSync(sharedForecastPath, 'utf8'));
      }
    } catch {
      // Loading below records the unavailable forecast without affecting the shift.
    }
    const start = now();
    const opts = { ...DEFAULT_OPTIONS, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)) };
    const policyTargets = Object.fromEntries((config.targets ?? []).map((target) => [target.name, {
      key: target.key,
      allowedPaths: [...(target.allowedPaths ?? config.allowedPaths ?? ['src/'])],
    }]));
    ledger = {
      shiftId,
      startedAt: istIso(start),
      deadline: istIso(new Date(start.getTime() + opts.hours * 3600 * 1000)),
      options: opts,
      // Snapshot only values that are safe and relevant to a later report. Never put credentials,
      // provider settings, or model names in the shift evidence.
      policy: {
        version: 2,
        limits: {
          maxChangedLines: config.maxChangedLines,
          maxTirionCalls: config.maxTirionCalls,
          fallbackBudgetUsd: config.fallbackBudgetUsd,
          maxShiftUsd: config.maxShiftUsd,
          maxMutateLines: config.maxMutateLines,
          minMutationScore: config.minMutationScore,
        },
        targets: policyTargets,
      },
      clockedIn: false,
      crewErrors: 0,
      crewErrorStreak: 0,
      tirionCalls: 0,
      spendUsd: 0,
      fallbackSpendUsd: 0,
      forecastPass: 1,
      provider: 'main',
      attempts: {},
      connectionWaits: [],
      fixes: [],
    };
    saveLedger();
    log('shift.started', `Shift ${shiftId} started; deadline ${ledger.deadline}`, { deadline: ledger.deadline, options: opts });
  }
  const loadedForecast = loadForecast(forecastPath);
  const forecast = loadedForecast?.forecast ?? null;
  const opts = ledger.options;
  if (loadedForecast?.forecast) {
    const counts = { provable: 0, weak: 0, impossible: 0, total: 0, targets: {} };
    for (const [targetName, target] of Object.entries(loadedForecast.forecast.targets)) {
      const targetCounts = { provable: 0, weak: 0, impossible: 0, total: 0 };
      for (const issue of Object.values(target?.issues ?? {})) {
        if (Object.hasOwn(targetCounts, issue?.verdict)) {
          targetCounts[issue.verdict]++;
          counts[issue.verdict]++;
          counts.total++;
          targetCounts.total++;
        }
      }
      counts.targets[targetName] = targetCounts;
    }
    if (!ledger.forecastLogged) {
      log('shift.forecast', 'Using forecast snapshot', { counts, measuredAt: loadedForecast.forecast.measuredAt });
      ledger.forecastLogged = true;
      saveLedger();
    }
  } else if (!ledger.forecastLogged) {
    log('shift.forecast', `No usable forecast${loadedForecast?.reason ? `: ${loadedForecast.reason}` : ''}`);
    ledger.forecastLogged = true;
    saveLedger();
  }

  // Clock-in: scan staging so issues fixed in earlier shifts show as closed (first start only).
  const targets = config.targets && config.targets.length
    ? config.targets
    : [configForTarget(config, {
        key: config.targetProjectKey, name: 'validator.js', dir: config.targetDir,
        stagingBranch: config.stagingBranch, repo: config.targetRepo, mainBranch: config.targetMainBranch,
        strykerConfigPath: config.strykerConfigPath, testCommand: config.targetTestCommand,
        allowedPaths: config.allowedPaths, allowedRules: config.allowedRules,
      })];

  if (opts.stagingScan && !ledger.clockedIn) {
    for (const t of targets) {
      const tCfg = configForTarget(config, t);
      resetWorkspace(git, tCfg);
      if (tCfg.coverageCommand && Array.isArray(tCfg.coverageCommand) && tCfg.coverageCommand.length > 0) {
        const [covCmd, ...covArgs] = tCfg.coverageCommand;
        try {
          const res = await exec(covCmd, covArgs, { cwd: t.dir, timeoutMs: config.commandTimeoutMs });
          const covOk = res?.code === 0;
          const covSecs = res?.seconds ?? 0;
          log('shift.coverage', `Clock-in: coverage run for ${t.name} ${covOk ? 'succeeded' : 'failed'} (${covSecs}s)`, {
            ok: covOk,
            seconds: covSecs,
            target: t.name,
          });
        } catch (err) {
          log('shift.coverage', `Clock-in: coverage run for ${t.name} failed (${err?.message ?? err})`, {
            ok: false,
            seconds: 0,
            target: t.name,
          });
        }
      }
      let message;
      let details;
      try {
        const s = await scan({
          cwd: t.dir, host: config.sonarHost, organization: config.sonarOrg,
          projectKey: t.key, branch: t.stagingBranch, token,
          sources: t.sonarSources ?? 'src', tests: t.sonarTests ?? 'test', timeoutMs: config.commandTimeoutMs,
        });
        let task = null;
        if (s.ok && s.ceTaskId && sonarClient?.waitForCeTask) task = await sonarClient.waitForCeTask(s.ceTaskId);
        const status = task?.status ?? (s.ok ? 'not checked' : `scan failed (exit ${s.exitCode})`);
        message = `Clock-in: scanned ${t.stagingBranch} so issues fixed in earlier shifts show as closed (${status})`;
        details = { ok: Boolean(s.ok), ceTaskId: s.ceTaskId ?? null, taskStatus: task?.status ?? null, seconds: s.seconds ?? null, target: t.name };
      } catch (err) {
        message = `Clock-in: staging scan failed (${err?.message ?? err}); Scout may see issues that are already fixed`;
        details = { ok: false, target: t.name };
      }
      log('shift.clock_in', message, details);
    }
    ledger.clockedIn = true;
    saveLedger();
  }

  const tirionUsage = (usage) => {
    if (!usage || usage.reused) return;
    const calls = Array.isArray(usage.attempts) ? usage.attempts : [{ usd: usage.usd, provider: usage.providerRole, role: usage.providerRole }];
    ledger.tirionCalls = (ledger.tirionCalls ?? 0) + (usage.calls ?? calls.length ?? 0);
    for (const attempt of calls) {
      const usd = typeof attempt.usd === 'number' ? attempt.usd : 0;
      ledger.spendUsd = (ledger.spendUsd ?? 0) + usd;
      if (attempt.providerRole === 'fallback' || attempt.role === 'fallback' || attempt.provider === 'fallback') ledger.fallbackSpendUsd = (ledger.fallbackSpendUsd ?? 0) + usd;
    }
    saveLedger();
  };
  const baseSurgeon = deps.surgeon ?? realSurgeon;
  const countedSurgeon = async (args) => {
    try {
      const result = await baseSurgeon(args);
      tirionUsage(result?.tirion);
      return result;
    } catch (err) {
      tirionUsage(err?.tirion);
      throw err;
    }
  };

  // Fire drill at clock-in
  const optsDrill = opts.drill ?? 'full';
  if (optsDrill !== 'off') {
    const drillPath = join(dir, 'drill.json');
    if (existsSync(drillPath)) {
      const drillData = readJsonFile(drillPath, null);
      const passed = drillData?.passed === true;
      log('shift.drill', `Drill already done: ${passed ? 'passed' : 'failed'}`, { passed });
      if (!passed) {
        const failure = drillData?.setupError || failureSummary(drillData) || 'fire drill failed';
        log('shift.refused_night', `Fire drill failed: ${failure}. Refusing to touch real code tonight.`);
        ledger.stopped = { reason: 'fire drill failed', at: istIso(now()) };
        saveLedger();
        shift.writeDone({ shiftId, stopReason: 'fire drill failed', counts: countLedger(ledger) });
        rmSync(lockPath, { force: true });
        if (report) {
          try {
            await report({ config, shiftDir: dir, shiftId, log, deps: { git, gh, runOmega } });
          } catch (err) {
            log('report.failed', `Morning report failed: ${err?.message ?? err}`);
          }
        }
        return { status: 'finished', counts: countLedger(ledger), stopReason: 'fire drill failed' };
      }
    } else {
      if (ledger.fixes.length > 0) {
        log('shift.drill', 'Restarted after a crash: running fire drill from the start');
      }
      const runDrillFn = deps.runDrill ?? realRunDrill;
      const drillOpts = optsDrill === 'quick' ? { only: ['T1', 'T5', 'T7', 'C1', 'B1', 'B2', 'B3'] } : {};
      const drillRes = await runDrillFn({ config, deps: { ...deps, surgeon: countedSurgeon }, shiftDir: dir, options: drillOpts });
      if (!drillRes.passed) {
        const failure = drillRes.setupError || failureSummary(drillRes) || 'fire drill failed';
        log('shift.refused_night', `Fire drill failed: ${failure}. Refusing to touch real code tonight.`);
        ledger.stopped = { reason: 'fire drill failed', at: istIso(now()) };
        saveLedger();
        shift.writeDone({ shiftId, stopReason: 'fire drill failed', counts: countLedger(ledger) });
        rmSync(lockPath, { force: true });
        if (report) {
          try {
            await report({ config, shiftDir: dir, shiftId, log, deps: { git, gh, runOmega } });
          } catch (err) {
            log('report.failed', `Morning report failed: ${err?.message ?? err}`);
          }
        }
        return { status: 'finished', counts: countLedger(ledger), stopReason: 'fire drill failed' };
      }
    }
  }

  // Historical runs are immutable for this shift. Only the current shift is reread so a completed
  // fix can invalidate older refusals before the next Surgeon call.
  const priorMutationHistory = completedMutationHistory(config.runsDir, { excludeShift: shiftId });
  const attempts = new Map(Object.entries(ledger.attempts ?? {}));
  ledger.attempts = Object.fromEntries(attempts);

  const record = (entry, issue) => {
    ledger.fixes.push(entry);
    saveLedger();
    if (entry.outcome === 'refused' && issue?.key) {
      addRefusal(config.runsDir, issue.key, {
        rule: issue.rule, file: issue.file, line: issue.line, reason: entry.reason, failedAt: entry.failedAt ?? null,
        shiftId, fix: `${shiftId}/${entry.runId}`,
      }, now);
    }
  };

  let stopReason = null;
  const recordDeadlineCrewError = ({ n, runId, target, issue, reason }) => {
    const attempt = (attempts.get(runId) ?? 0) + 1;
    attempts.set(runId, attempt);
    ledger.attempts[runId] = attempt;
    ledger.crewErrors += 1;
    ledger.crewErrorStreak += 1;
    saveLedger();
    if (!inLedger(runId)) record({ n, runId, target, issueKey: issue?.key ?? null, outcome: 'crew_error', reason, failedAt: 'deadline', crewError: true }, issue);
    openRunDir({ runsDir: dir, runId }).writeDone({ outcome: 'crew_error', reason });
    ledger.stopped = { reason: 'deadline passed', at: istIso(now()) };
    saveLedger();
    stopReason = 'deadline passed';
  };

  const stopCheck = () => {
    if (ledger.stopped?.reason) return ledger.stopped.reason;
    const last = ledger.fixes.at(-1);
    if (last && !last.issueKey && last.outcome === 'nothing to land') return 'no issues left';
    if ((ledger.tirionCalls ?? 0) >= config.maxTirionCalls) return 'Tirion call cap reached';
    if (ledger.provider === 'fallback' && (ledger.fallbackSpendUsd ?? 0) >= config.fallbackBudgetUsd) return 'fallback budget reached';
    const isPaid = config.tirionProviderProfile !== 'claude_code' || ledger.provider === 'fallback';
    if (isPaid && (ledger.spendUsd ?? 0) >= config.maxShiftUsd) return 'spend cap reached';
    if (ledger.crewErrorStreak >= MAX_CREW_ERRORS_IN_A_ROW) return `${MAX_CREW_ERRORS_IN_A_ROW} crew errors in a row`;
    const remainingMs = Date.parse(ledger.deadline) - now().getTime();
    if (remainingMs <= 0) return 'deadline passed';
    if (remainingMs <= REPORT_RESERVE_SECONDS * 1000) return 'report reserve reached';
    if (opts.maxFixes && countLedger(ledger).fixes >= opts.maxFixes) return 'max fixes reached';
    return null;
  };

  const shiftLogForResume = existsSync(join(dir, 'log.jsonl'))
    ? readFileSync(join(dir, 'log.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).flatMap((l) => {
        try { return [JSON.parse(l)]; } catch { return []; }
      })
    : [];
  const currentPass = ledger.forecastPass ?? 1;
  const exhaustedTargetNames = new Set(
    shiftLogForResume.filter((l) => l.event === 'shift.target_exhausted' && l.target && (l.pass ?? 1) === currentPass).map((l) => l.target)
  );
  const deferredTargetNames = new Set(
    shiftLogForResume.filter((l) => l.event === 'shift.target_deferred' && l.target).map((l) => l.target)
  );
  const terminalOutcomes = new Set(['proven', 'refused', 'crew_error', 'crew error']);
  const lastTerminalFix = [...ledger.fixes].reverse().find((fix) => terminalOutcomes.has(fix?.outcome));
  const lastTerminalIndex = lastTerminalFix ? targets.findIndex((target) => target.name === lastTerminalFix.target) : -1;
  let targetIndex = lastTerminalIndex >= 0 ? (lastTerminalIndex + 1) % targets.length : 0;

  const nextAvailableTargetIndex = (start) => {
    for (let offset = 0; offset < targets.length; offset++) {
      const index = (start + offset) % targets.length;
      const name = targets[index].name;
      if (!exhaustedTargetNames.has(name) && !deferredTargetNames.has(name)) return index;
    }
    return -1;
  };
  const switchForecastPassIfNeeded = () => {
    if (!forecast || (ledger.forecastPass ?? 1) !== 1) return -1;
    ledger.forecastPass = 2;
    saveLedger();
    log('shift.forecast_pass', 'Forecast pass 1 exhausted; starting pass 2', { pass: 2 });
    exhaustedTargetNames.clear();
    return nextAvailableTargetIndex(0);
  };
  targetIndex = nextAvailableTargetIndex(targetIndex);

  const loggedUnavailableTargets = new Set();
  for (;;) {
    const folders = fixFolders(dir);
    const lastFolder = folders.at(-1);
    let n;
    let activeTarget = null;
    let activeTargetConfig = null;
    let resumedSourceRevision = null;
    let resumedPolicyKey = null;

    if (lastFolder !== undefined && !inLedger(fixId(lastFolder))) {
      n = lastFolder; // resume the unfinished fix; no workspace reset
      const runState = openRunDir({ runsDir: dir, runId: fixId(n) }).readState();
      const scoutPickStep = runState.steps?.scout_pick;
      resumedSourceRevision = scoutPickStep?.sourceRevision ?? runState.sourceRevision ?? null;
      resumedPolicyKey = scoutPickStep?.policyKey ?? runState.policyKey ?? null;
      const targetName = runState.target || scoutPickStep?.target;
      activeTarget = targets.find((t) => t.name === targetName) ?? targets[targetIndex] ?? targets[0];
      activeTargetConfig = configForTarget(config, activeTarget);
    } else {
      stopReason = stopCheck();
      if (stopReason) break;

      if (targetIndex < 0) {
        targetIndex = switchForecastPassIfNeeded();
        if (targetIndex < 0) {
          stopReason = 'no issues left';
          break;
        }
      }
      activeTarget = targets[targetIndex];
      activeTargetConfig = configForTarget(config, activeTarget);

      n = Math.max(0, lastFolder ?? 0, ...ledger.fixes.map((f) => f.n)) + 1;
      if (opts.adaptiveScout) {
        const remainingSeconds = Math.max(0, Math.ceil((Date.parse(ledger.deadline) - now().getTime()) / 1000));
        const timing = projectProofTiming({ records: priorMutationHistory, target: activeTarget.name, remainingSeconds });
        if (timing.enoughTimeRemains === false) {
          log('shift.target_deferred', `Deferred target ${activeTarget.name}: proof timing leaves insufficient time`, {
            target: activeTarget.name, timing,
          });
          deferredTargetNames.add(activeTarget.name);
          targetIndex = nextAvailableTargetIndex((targetIndex + 1) % targets.length);
          if (targetIndex < 0) {
            targetIndex = switchForecastPassIfNeeded();
            if (targetIndex < 0) {
              stopReason = 'all targets deferred by proof timing';
              break;
            }
          }
          continue;
        }
      }
      resetWorkspace(git, activeTargetConfig);
    }
    const runId = fixId(n);
    const resumedState = lastFolder !== undefined && !inLedger(runId)
      ? openRunDir({ runsDir: dir, runId }).readState()
      : null;
    if (resumedState && Date.parse(ledger.deadline) - now().getTime() <= 0 && !resumedState.steps?.prover_prove) {
      const issue = resumedState.steps?.scout_pick?.issue ?? null;
      const reason = 'crew error: deadline passed before unfinished fix could complete';
      recordDeadlineCrewError({ n, runId, target: activeTarget.name, issue, reason });
      break;
    }
    const refuseList = readRefuseList(config.runsDir).issues;
    const forecastRetries = new Set(forecast ? retryKeys(forecast, activeTarget.name) : []);
    const measuredAt = forecast ? Date.parse(forecast.targets?.[activeTarget.name]?.measuredAt ?? forecast.measuredAt) : Number.NaN;
    const refused = opts.retryRefused
      ? []
      : Object.keys(refuseList).filter((key) => !(forecastRetries.has(key) && Number.isFinite(measuredAt) && Date.parse(refuseList[key]?.refusedAt) < measuredAt));
    const forecastExcluded = forecast ? excludedKeys(forecast, activeTarget.name, ledger.forecastPass ?? 1) : [];
    const exclude = [...new Set([
      ...refused,
      ...(opts.retryRefused ? [] : (activeTarget.priorRefusalKeys ?? [])),
      ...forecastExcluded,
      ...ledger.fixes.map((f) => f.issueKey).filter(Boolean),
    ])];
    const journal = join(dir, runId, 'journal');
    mkdirSync(journal, { recursive: true });
    process.env.OMEGA_TOOL_JOURNAL_DIR = journal;

    const fixConfig = {
      ...activeTargetConfig,
      runsDir: dir,
      memoryRunsDir: config.memoryRunsDir ?? config.runsDir,
      shiftId,
      sourceRevision: resumedSourceRevision ?? sourceRevisionFor(activeTargetConfig),
      policyKey: resumedPolicyKey ?? policyKeyFor(activeTargetConfig),
      onMutationStart: ({ child, mutate }) => {
        const rd = openRunDir({ runsDir: dir, runId });
        rd.log('prover', 'prover.mutation_started', `Stryker mutation process started for ${mutate}`, { pid: child?.pid ?? null, mutate });
        deps.onMutationStart?.({ child, mutate, runId });
      },
      onMutationClose: (event) => deps.onMutationClose?.({ ...event, runId }),
      useFallback: ledger.provider === 'fallback',
      shiftAttempt: (attempts.get(runId) ?? 0) + 1,
      deadline: ledger.deadline,
      now,
    };
    const adaptiveOrder = opts.adaptiveScout ? (candidates) => {
      if (!Array.isArray(candidates) || candidates.length < 2) return candidates;
      const currentMutationHistory = completedMutationHistory(config.runsDir, { onlyShift: shiftId });
      const decisions = candidates.map((candidate) => adaptiveScoutObservation({
        runsDir: config.runsDir,
        history: [...priorMutationHistory, ...currentMutationHistory],
        issue: { ...candidate, target: activeTarget.name },
        now: now(),
        deadline: ledger.deadline,
        before: { startedAt: ledger.startedAt, sequence: n },
      }));
      const eligible = candidates.filter((_, index) => !decisions[index]?.wouldDefer);
      const deferred = candidates.filter((_, index) => decisions[index]?.wouldDefer);
      // Deferred issues stay eligible as a conservative fallback when every candidate is deferred.
      return eligible.length > 0 ? [...eligible, ...deferred] : candidates;
    } : null;

    const observe = ({ issue, rd, runId: observedRunId }) => {
      try {
        const currentHistory = completedMutationHistory(config.runsDir, { onlyShift: shiftId });
        const observation = adaptiveScoutObservation({
          runsDir: config.runsDir,
          history: [...priorMutationHistory, ...currentHistory],
          issue: { ...issue, target: activeTarget.name },
          now: now(),
          deadline: ledger.deadline,
          before: { startedAt: ledger.startedAt, sequence: n },
        });
        try {
          const priorEvents = rd.readLog();
          if (!priorEvents.some((entry) => entry.event === 'scout.adaptive_timing' && entry.fix === observedRunId)) {
            rd.log('scout', 'scout.adaptive_timing',
              `Adaptive Scout timing observation for ${issue.rule} ${issue.file}:${issue.line} (observation only)`,
              { ...observation, fix: observedRunId, target: activeTarget.name });
          }
          if (observation.wouldDefer && !priorEvents.some((entry) => entry.event === 'scout.adaptive_would_defer' && entry.fix === observedRunId)) {
            rd.log('scout', 'scout.adaptive_would_defer',
              `Adaptive Scout would defer ${issue.rule} ${issue.file}:${issue.line} after ${observation.priorMutationRefusals} historical mutation refusals (observation only)`,
              { ...observation, fix: observedRunId, target: activeTarget.name });
          }
        } catch {
          // Observation logging is not part of the Surgeon path.
        }
        return observation;
      } catch (err) {
        // Historical corruption or an unavailable observation sink must never block Surgeon.
        return { observational: true, historicalSimulationOnly: true, unavailable: true, reason: String(err?.message ?? err) };
      }
    };

    let result = null;
    let error = null;
    try {
      result = await runOneFix({ config: fixConfig, deps: { ...deps, surgeon: countedSurgeon, exclude, observe, ...(adaptiveOrder ? { adaptiveOrder } : {}) }, runId });
      if (result?.status === 'failed') error = result.error ?? `workflow ${result.workflowStatus ?? 'failed'}`;
    } catch (err) {
      error = err?.message ?? String(err);
    }

    const scoutPickStep = result?.state?.steps?.scout_pick;
    if (scoutPickStep?.coverage === 'unavailable' && !loggedUnavailableTargets.has(activeTarget.name)) {
      loggedUnavailableTargets.add(activeTarget.name);
      log('shift.coverage_unavailable', `Scout coverage unavailable for target ${activeTarget.name}: ${scoutPickStep.coverageReason}`, {
        target: activeTarget.name,
        reason: scoutPickStep.coverageReason,
      });
    }

    const fixStep = result?.state?.steps?.surgeon_fix;
    const noModelReason = [fixStep?.reason, error].find((value) => typeof value === 'string' && /no model available/.test(value)) ?? null;
    const isInfraError = Boolean(error || (fixStep && !fixStep.ok && fixStep.infra));

    if (noModelReason) {
      const state = openRunDir({ runsDir: dir, runId }).readState();
      const issue = state.steps?.scout_pick?.issue ?? null;
      if (!inLedger(runId)) record({ n, runId, target: activeTarget.name, issueKey: issue?.key ?? null, outcome: 'crew_error', reason: `crew error: ${noModelReason}`, failedAt: 'surgeon', crewError: true }, issue);
      ledger.stopped = { reason: noModelReason, at: istIso(now()) };
      saveLedger();
      log('shift.no_model', `Shift stopped: ${noModelReason}`, { reason: noModelReason, fix: runId, target: activeTarget.name });
      stopReason = noModelReason;
      break;
    }

    if (isInfraError) {
      const state = openRunDir({ runsDir: dir, runId }).readState();
      const proofFinished = Boolean(state.steps?.prover_prove);
      const deadlineExpired = Date.parse(ledger.deadline) - now().getTime() <= 0;
      if (deadlineExpired && !proofFinished) {
        const issue = state.steps?.scout_pick?.issue ?? null;
        const reason = `crew error: deadline passed (${error || fixStep?.reason || 'command did not finish'})`;
        recordDeadlineCrewError({ n, runId, target: activeTarget.name, issue, reason });
        break;
      }
      const diagnostic = fixStep?.evidence?.diagnostic;
      const errMessage = error || fixStep?.reason || 'Surgeon infrastructure error';
      const loggedErrMessage = diagnostic && !String(errMessage).includes(diagnostic) ? `${errMessage} (diagnostic: ${diagnostic})` : errMessage;
      const connectionWaits = Array.isArray(ledger.connectionWaits) ? ledger.connectionWaits : (ledger.connectionWaits = []);
      const waitsForFix = connectionWaits.filter((entry) => entry.fix === runId).length;
      if (sonarIsUp && waitsForFix < 5 && (isConnectionError(errMessage) || !(await sonarIsUp()))) {
        const waitEntry = { fix: runId, at: istIso(now()), seconds: null, back: false };
        connectionWaits.push(waitEntry);
        saveLedger();
        log('shift.connection_lost', `Connection lost on ${runId}: ${loggedErrMessage}; waiting, then ${runId} resumes`, { fix: runId, reason: loggedErrMessage });
        const waited = await waitForConnection({
          isUp: sonarIsUp,
          sleep,
          now,
          giveUpAt: new Date(Date.parse(ledger.deadline) - REPORT_RESERVE_SECONDS * 1000),
        });
        waitEntry.seconds = waited.seconds;
        waitEntry.back = waited.back;
        saveLedger();
        if (waited.back) {
          log('shift.connection_back', `Connection is back after ${waited.seconds} s; resuming ${runId}`, { fix: runId, seconds: waited.seconds });
          continue;
        }
      }
      const attempt = (attempts.get(runId) ?? 0) + 1;
      attempts.set(runId, attempt);
      ledger.attempts[runId] = attempt;
      ledger.crewErrors += 1;
      ledger.crewErrorStreak += 1;
      saveLedger();
      const issue = openRunDir({ runsDir: dir, runId }).readState().steps.scout_pick?.issue ?? null;
      if (attempt < 2) {
        const capReason = stopCheck();
        if (!proofFinished && ['Tirion call cap reached', 'fallback budget reached', 'spend cap reached', 'deadline passed', 'report reserve reached'].includes(capReason)) {
          log('shift.crew_error', `Crew error on ${runId}: ${loggedErrMessage}; cap reached before retry`, { fix: runId, target: activeTarget.name, attempt, cap: capReason });
          record({ n, runId, target: activeTarget.name, issueKey: issue?.key ?? null, outcome: 'crew_error', reason: `crew error: ${loggedErrMessage}`, failedAt: fixStep?.infra ? 'surgeon' : 'crew', crewError: true }, issue);
          targetIndex = nextAvailableTargetIndex((targetIndex + 1) % targets.length);
          continue;
        }
        log('shift.crew_error', `Crew error on ${runId}: ${loggedErrMessage}; retrying ${runId} once (it resumes)`, { fix: runId, target: activeTarget.name, attempt });
        continue;
      }
      log('shift.crew_error', `Crew error on ${runId} again: ${loggedErrMessage}; counted as crew error`, { fix: runId, target: activeTarget.name, attempt });
      record({
        n, runId, target: activeTarget.name, issueKey: issue?.key ?? null, outcome: 'crew_error', reason: `crew error: ${loggedErrMessage}`, failedAt: fixStep?.infra ? 'surgeon' : 'crew', crewError: true,
      }, issue);
      targetIndex = nextAvailableTargetIndex((targetIndex + 1) % targets.length);
      continue;
    }

    ledger.crewErrorStreak = 0;
    if (fixStep?.tirion?.providerRole === 'fallback' && ledger.provider !== 'fallback') {
      ledger.provider = 'fallback';
      ledger.fallbackSwitchedAt = istIso(now());
      const hhmm = ledger.fallbackSwitchedAt.slice(11, 16);
      log('shift.fallback', `Claude plan limit reached at ${hhmm}; switching Tirion to ${config.tirionFallbackModel} (budget $${config.fallbackBudgetUsd})`);
      saveLedger();
    }
    if (fixStep?.reason?.includes('no model available')) {
      ledger.stopped = { reason: 'no model available', at: istIso(now()) };
    }
    const c = classify(result.state);

    if (!c.issue) {
      const scoutPickStep = result.state?.steps?.scout_pick;
      const checkedCount = scoutPickStep?.totalChecked ?? scoutPickStep?.candidates ?? 0;
      log('shift.target_exhausted', `Target ${activeTarget.name} has no open in-scope issues (${checkedCount} checked)`, {
        target: activeTarget.name,
        checked: checkedCount,
        pass: ledger.forecastPass ?? 1,
      });
      exhaustedTargetNames.add(activeTarget.name);
      targetIndex = nextAvailableTargetIndex((targetIndex + 1) % targets.length);
      if (targetIndex >= 0) {
        rmSync(join(dir, runId), { recursive: true, force: true });
        continue;
      }
      targetIndex = switchForecastPassIfNeeded();
      if (targetIndex >= 0) {
        rmSync(join(dir, runId), { recursive: true, force: true });
        continue;
      }
      stopReason = 'no issues left';
      record({ n, runId, target: activeTarget.name, issueKey: null, outcome: 'nothing to land', reason: 'no issues left' });
      break;
    }

    const entry = {
      n, runId, target: activeTarget.name, issueKey: c.issue?.key ?? null, outcome: c.outcome, reason: c.reason, failedAt: c.failedAt,
      ...proofFacts(result.state),
    };
    record(entry, c.issue);
    if (terminalOutcomes.has(c.outcome)) {
      targetIndex = nextAvailableTargetIndex((targetIndex + 1) % targets.length);
    }
    if (
      process.env.GS_REVIEW_LAB === '1'
      && activeTarget.name === 'exceljs'
      && c.outcome === 'refused'
      && c.failedAt === 'mutation'
      && result.state.steps.prover_prove?.evidence?.mutation?.changedLine?.survived > 0
    ) {
      try {
        execFileSync('/usr/bin/python3', [
          fileURLToPath(new URL('../../tools/live-review.py', import.meta.url)),
          '--fix-dir',
          join(dir, runId),
        ], {
          timeout: 5000,
          shell: false,
          env: { PATH: '/usr/bin:/bin', PYTHONDONTWRITEBYTECODE: '1' },
        });
        log('shift.review_lab', `Review lab generated for ${runId}`, {
          fix: runId,
          generated: existsSync(join(dir, runId, 'lab/spec.cjs')),
        });
      } catch (err) {
        log('shift.review_lab', `Review lab failed for ${runId}`, {
          fix: runId,
          generated: existsSync(join(dir, runId, 'lab/spec.cjs')),
          failure: String(err?.message ?? err).slice(0, 500),
        });
      }
    }
    try {
      const crewMem = await openCrewMemory({ config: { ...fixConfig, memoryRunsDir: config.memoryRunsDir ?? config.runsDir } });
      const written = await crewMem.writeMemoriesFromFixState(result?.state ?? {}, {
        shiftId, fixId: runId, defaultTarget: activeTarget.name,
        sourceRevision: fixConfig.sourceRevision, policyKey: fixConfig.policyKey,
      });
      for (const m of written) {
        log('shift.memory_written', `Crew memory written: ${m.content}`, {
          id: m.id,
          kind: m.metadata?.kind,
          file: m.metadata?.file,
          target: m.metadata?.target,
        });
      }
    } catch {
      // skip
    }
    const spendDetails = (ledger.spendUsd ?? 0) > 0 ? { spendUsd: ledger.spendUsd } : {};
    log('shift.fix_done', `${runId}: ${c.outcome} ${c.issue.rule} ${c.issue.file}:${c.issue.line}${c.outcome === 'proven' ? '' : ` (${c.reason})`}`, {
      fix: runId, target: activeTarget.name, issueKey: c.issue.key, outcome: c.outcome, reason: c.reason, ...spendDetails,
    });
  }

  // Clock-out.
  const counts = countLedger(ledger);
  log('shift.stopped', `Shift stopped: ${stopReason}`, { reason: stopReason });
  ledger.stopped = { reason: stopReason, at: istIso(now()) };
  saveLedger();
  shift.writeDone({ shiftId, stopReason, counts });
  rmSync(lockPath, { force: true });
  log('shift.clocked_out', `Clocked out: ${counts.proven} proven, ${counts.refused} refused, ${counts.crewErrors} crew errors, ${counts.fixes} fixes`, { counts });

  // Morning report: a failure here is logged and never undoes the shift.
  if (report) {
    try {
      await report({ config, shiftDir: dir, shiftId, log, deps: { git, gh, runOmega } });
    } catch (err) {
      log('report.failed', `Morning report failed: ${err?.message ?? err}`);
    }
  }
  return { status: 'finished', counts, stopReason };
}
