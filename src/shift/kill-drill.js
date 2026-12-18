import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertRunId, openRunDir } from '../run/run-dir.js';

const FIX_FOLDER = /^fix-(\d+)$/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readPid(path) {
  if (!existsSync(path)) return null;
  const pid = Number.parseInt(readFileSync(path, 'utf8').trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

/** How many lines with this event the shift's fix folders' log.jsonl files hold. */
export function countFixEvents(shiftDir, event) {
  if (!existsSync(shiftDir)) return 0;
  let count = 0;
  for (const entry of readdirSync(shiftDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !FIX_FOLDER.test(entry.name)) continue;
    const logPath = join(shiftDir, entry.name, 'log.jsonl');
    if (!existsSync(logPath)) continue;
    for (const line of readFileSync(logPath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        if (JSON.parse(line).event === event) count += 1;
      } catch {
        // a half-written last line; the next poll reads it whole
      }
    }
  }
  return count;
}

/**
 * The planned, labelled kill: waits for the nth `afterEvent` line in the fix logs, waits delaySeconds, logs a
 * "drill.kill" line in the shift log and SIGKILLs the crew pid in <shift>/worker.pid. Never kills the supervisor.
 * @returns {Promise<{pid: number}>}
 */
export async function runKillDrill({
  runsDir, shiftId, afterEvent, nth = 1, delaySeconds = 5, pollMs = 1000, timeoutMs = Infinity,
  now = () => new Date(), onLog, kill = (pid, signal) => process.kill(pid, signal),
}) {
  const shift = openRunDir({ runsDir, runId: assertRunId(shiftId), now, onLog });
  const dir = shift.paths.dir;
  const started = Date.now();
  while (countFixEvents(dir, afterEvent) < nth) {
    if (Date.now() - started > timeoutMs) throw new Error(`No ${afterEvent} #${nth} within ${timeoutMs} ms`);
    await sleep(pollMs);
  }
  if (delaySeconds > 0) await sleep(delaySeconds * 1000);
  const pid = readPid(join(dir, 'worker.pid'));
  if (!pid) throw new Error(`No crew pid in ${join(dir, 'worker.pid')}`);
  const supervisorPid = readPid(join(dir, 'supervisor.pid'));
  if (pid === supervisorPid || pid === process.pid) {
    throw new Error(`Refusing to kill pid ${pid}: it is the supervisor or this drill, not the crew`);
  }
  shift.log('drill', 'drill.kill',
    `PLANNED DRILL: killing the crew (pid ${pid}) with SIGKILL mid-shift to prove crash recovery`,
    { pid, afterEvent, nth, delaySeconds });
  kill(pid, 'SIGKILL');
  return { pid };
}
