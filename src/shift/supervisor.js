import { spawn as realSpawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openRunDir } from '../run/run-dir.js';

export const DEFAULT_RESTART_DELAYS_MS = Object.freeze([10_000, 30_000, 60_000]);
export const MAX_RESTARTS = 20;
/** bin/shift.js exits with this code when a live crew holds the shift lock; the supervisor does not restart then. */
export const LOCKED_EXIT_CODE = 3;
const SIGNAL_EXIT_CODES = Object.freeze({ SIGINT: 130, SIGTERM: 143 });

const seconds = (ms) => `${Math.round(ms / 10) / 100}s`;

/**
 * Keeps a shift crew running: spawns `node <childArgv...>` (stdio inherited) and restarts it when it stops before
 * <shift>/done.json exists, waiting delaysMs[i] (the last delay repeats) before restart i+1, at most maxRestarts times.
 * stop(signal) forwards the signal to the child and ends without restarting.
 * @param {{runsDir: string, shiftId: string, childArgv: string[], delaysMs?: number[], maxRestarts?: number,
 *   now?: () => Date, onLog?: Function, spawn?: Function, env?: object}} options
 * @returns {{done: Promise<number>, stop: (signal: 'SIGINT'|'SIGTERM') => void, readonly child: object|null}}
 */
export function superviseShift({
  runsDir, shiftId, childArgv, delaysMs = DEFAULT_RESTART_DELAYS_MS, maxRestarts = MAX_RESTARTS,
  now = () => new Date(), onLog, spawn = realSpawn, env = process.env,
}) {
  const shift = openRunDir({ runsDir, runId: shiftId, now, onLog });
  mkdirSync(shift.paths.dir, { recursive: true });
  writeFileSync(join(shift.paths.dir, 'supervisor.pid'), `${process.pid}\n`);

  let child = null;
  let stopped = null;
  let restarts = 0;
  let wake = null;
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });

  const start = () => {
    child = spawn(process.execPath, childArgv, { stdio: 'inherit', env });
    child.on('exit', (code, signal) => { onExit(code, signal); });
  };

  async function onExit(code, signal) {
    child = null;
    if (stopped) return finish(SIGNAL_EXIT_CODES[stopped] ?? 1);
    if (shift.isDone()) return finish(0);
    const how = signal ? `signal ${signal}` : `exit code ${code}`;
    if (code === LOCKED_EXIT_CODE) {
      shift.log('supervisor', 'supervisor.gave_up', `Crew could not start (${how}): another crew holds the shift lock; not restarting`, { code, signal });
      return finish(1);
    }
    if (restarts >= maxRestarts) {
      shift.log('supervisor', 'supervisor.gave_up', `Crew stopped unexpectedly (${how}) after ${maxRestarts} restarts; giving up`, { code, signal, restarts });
      return finish(1);
    }
    restarts += 1;
    const delay = delaysMs[Math.min(restarts - 1, delaysMs.length - 1)];
    shift.log('supervisor', 'supervisor.restart',
      `Crew stopped unexpectedly (${how}); restarting in ${seconds(delay)}, restart ${restarts} of ${maxRestarts}`,
      { code, signal, restart: restarts, delayMs: delay });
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
    if (child) child.kill(signal);
    else wake?.();
  }

  start();
  return {
    done,
    stop,
    get child() { return child; },
  };
}
