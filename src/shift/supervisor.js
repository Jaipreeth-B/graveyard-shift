import { spawn as realSpawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openRunDir } from '../run/run-dir.js';

export const DEFAULT_RESTART_DELAYS_MS = Object.freeze([10_000, 30_000, 60_000]);
export const MAX_RESTARTS = 20;
/** bin/shift.js exits with this code when a live crew holds the shift lock; the supervisor does not restart then. */
export const LOCKED_EXIT_CODE = 3;
export const MAX_DUPLICATE_FAILURES = 3;
const SIGNAL_EXIT_CODES = Object.freeze({ SIGINT: 130, SIGTERM: 143 });

const defaultKillGroup = (pgid, signal) => { process.kill(-pgid, signal); };
const seconds = (ms) => `${Math.round(ms / 10) / 100}s`;

export function classifySupervisorFailure(code, signal) {
  if (signal) return { kind: signal === 'SIGKILL' ? 'crash' : 'signal', fingerprint: `signal:${signal}` };
  if (code === LOCKED_EXIT_CODE) return { kind: 'lock', fingerprint: `exit:${code}` };
  if (code === 0) return { kind: 'clean', fingerprint: 'exit:0' };
  return { kind: 'exit', fingerprint: `exit:${code ?? 'unknown'}` };
}

/**
 * Keeps a shift crew running: spawns `node <childArgv...>` (stdio inherited) and restarts it when it stops before
 * <shift>/done.json exists, waiting delaysMs[i] (the last delay repeats) before restart i+1, at most maxRestarts times.
 * The crew runs in its own process group (detached), so after it dies the supervisor SIGKILLs whatever is left in
 * that group (test runner, Stryker, scanner) before restarting or giving up; a re-run must not collide with orphans.
 * stop(signal) forwards the signal to the crew's whole group and ends without restarting.
 * @param {{runsDir: string, shiftId: string, childArgv: string[], delaysMs?: number[], maxRestarts?: number,
 *   now?: () => Date, onLog?: Function, spawn?: Function, env?: object,
 *   killGroup?: (pgid: number, signal: string) => void}} options
 * @returns {{done: Promise<number>, stop: (signal: 'SIGINT'|'SIGTERM') => void, readonly child: object|null}}
 */
export function superviseShift({
  runsDir, shiftId, childArgv, delaysMs = DEFAULT_RESTART_DELAYS_MS, maxRestarts = MAX_RESTARTS,
  maxDuplicateFailures = MAX_DUPLICATE_FAILURES,
  now = () => new Date(), onLog, spawn = realSpawn, env = process.env, killGroup = defaultKillGroup,
}) {
  const shift = openRunDir({ runsDir, runId: shiftId, now, onLog });
  mkdirSync(shift.paths.dir, { recursive: true });
  writeFileSync(join(shift.paths.dir, 'supervisor.pid'), `${process.pid}\n`);

  let child = null;
  let stopped = null;
  let restarts = 0;
  let lastCrashFixCount = null;
  const duplicateFailures = new Map();
  let wake = null;
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });

  const start = () => {
    // detached: the crew leads its own process group, so its children can be swept after a crash.
    const crew = spawn(process.execPath, childArgv, { stdio: 'inherit', env, detached: true });
    child = crew;
    crew.on('exit', (code, signal) => {
      onExit(crew.pid, code, signal).catch(onExitFailed);
    });
  };

  /**
   * onExit rejected (for example a log write failed): logs supervisor.error if the log still works and ends the
   * supervisor with exit code 1, so there is no unhandled rejection and `done` never hangs.
   */
  function onExitFailed(err) {
    child = null;
    wake = null;
    const reason = err?.message ?? String(err);
    try {
      shift.log('supervisor', 'supervisor.error',
        `Supervisor failed while handling the crew's exit: ${reason}; not restarting`, { error: reason });
    } catch {
      // The log itself is what failed; the exit code still reports the failure.
    }
    finish(1);
  }

  /** SIGKILLs what is left of the crew's process group; logs supervisor.sweep when something was still there. */
  function sweep(crewPid) {
    if (!crewPid) return;
    try {
      killGroup(crewPid, 'SIGKILL');
    } catch (err) {
      if (err?.code !== 'ESRCH') {
        shift.log('supervisor', 'supervisor.sweep_failed',
          `Could not stop leftover processes from the crashed crew (process group ${crewPid}): ${err?.message ?? err}`, { pgid: crewPid });
      }
      return;
    }
    shift.log('supervisor', 'supervisor.sweep',
      `Stopped leftover processes from the crashed crew (process group ${crewPid}) before restarting`, { pgid: crewPid });
  }

  async function onExit(crewPid, code, signal) {
    child = null;
    if (stopped) return finish(SIGNAL_EXIT_CODES[stopped] ?? 1);
    if (shift.isDone()) return finish(0);
    sweep(crewPid);
    const how = signal ? `signal ${signal}` : `exit code ${code}`;
    const failure = classifySupervisorFailure(code, signal);
    let fixCount = null;
    try {
      const ledger = JSON.parse(readFileSync(join(shift.paths.dir, 'shift.json'), 'utf8'));
      if (Array.isArray(ledger.fixes)) fixCount = ledger.fixes.length;
    } catch {
      // Missing or unreadable ledgers provide no evidence of progress.
    }
    if (fixCount !== null && lastCrashFixCount !== null && fixCount > lastCrashFixCount) duplicateFailures.clear();
    if (fixCount !== null) lastCrashFixCount = fixCount;
    const duplicateCount = (duplicateFailures.get(failure.fingerprint) ?? 0) + 1;
    duplicateFailures.set(failure.fingerprint, duplicateCount);
    if (code === LOCKED_EXIT_CODE) {
      shift.log('supervisor', 'supervisor.gave_up', `Crew could not start (${how}): another crew holds the shift lock; not restarting`, { code, signal });
      return finish(1);
    }
    if (restarts >= maxRestarts) {
      shift.log('supervisor', 'supervisor.gave_up', `Crew stopped unexpectedly (${how}) after ${maxRestarts} restarts; giving up`, {
        code, signal, restarts, failureClass: failure.kind, failureFingerprint: failure.fingerprint, duplicateFailures: duplicateCount,
      });
      return finish(1);
    }
    if (duplicateCount >= maxDuplicateFailures) {
      shift.log('supervisor', 'supervisor.gave_up', `Crew stopped unexpectedly (${how}) ${duplicateCount} times with the same failure; not retrying`, {
        code, signal, restarts, failureClass: failure.kind, failureFingerprint: failure.fingerprint, duplicateFailures: duplicateCount,
      });
      return finish(1);
    }
    restarts += 1;
    const delay = delaysMs[Math.min(restarts - 1, delaysMs.length - 1)];
    shift.log('supervisor', 'supervisor.restart',
      `Crew stopped unexpectedly (${how}); restarting in ${seconds(delay)}, restart ${restarts} of ${maxRestarts}`,
      { code, signal, restart: restarts, delayMs: delay, failureClass: failure.kind, failureFingerprint: failure.fingerprint, duplicateFailures: duplicateCount });
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, delay);
      wake = () => { clearTimeout(timer); resolve(); };
    });
    wake = null;
    if (stopped) return finish(SIGNAL_EXIT_CODES[stopped] ?? 1);
    start();
    return undefined;
  }

  function stop(signal) {
    if (stopped) return;
    stopped = signal;
    shift.log('supervisor', 'supervisor.stopped', 'Stopped by a human; not restarting', { signal });
    if (child) {
      try {
        killGroup(child.pid, signal);
      } catch {
        child.kill(signal);
      }
    } else wake?.();
  }

  start();
  return {
    done,
    stop,
    get child() { return child; },
  };
}
