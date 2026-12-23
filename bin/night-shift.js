#!/usr/bin/env node
// Supervisor: runs bin/shift.js and restarts it (same shift id) whenever it stops before the shift clocks out.
// Usage: node bin/night-shift.js [--shift-id ID] [--hours 6.5] [--max-fixes N] [--retry-refused] [--no-staging-scan]
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { generateDashboard } from './dashboard.js';
import { loadConfig } from '../src/config.js';
import { parseShiftArgs, shiftArgv } from '../src/shift/args.js';
import { isCrewPidAlive } from '../src/shift/process-identity.js';
import { LOCKED_EXIT_CODE, superviseShift } from '../src/shift/supervisor.js';

const SHIFT_BIN = fileURLToPath(new URL('./shift.js', import.meta.url));
const printLine = (entry) => console.log(`${entry.at.slice(11, 19)} ${entry.role.padEnd(7)} ${entry.message}`);

let parsed;
try {
  parsed = parseShiftArgs(process.argv.slice(2));
} catch (err) {
  console.error(err?.message ?? err);
  process.exit(1);
}
const config = loadConfig();
const completedPath = `${config.runsDir}/${parsed.shiftId}/done.json`;
if (existsSync(completedPath)) process.exit(0);
const pidPath = `${config.runsDir}/${parsed.shiftId}/supervisor.pid`;
const livePid = existsSync(pidPath) ? Number.parseInt(readFileSync(pidPath, 'utf8').trim(), 10) : null;
if (livePid !== process.pid && isCrewPidAlive(livePid, 'bin/night-shift.js', parsed.shiftId)) {
  console.error(`Shift ${parsed.shiftId} is already running (supervisor pid ${livePid}); nothing started.`);
  process.exit(LOCKED_EXIT_CODE);
}
const stoppedPath = `${config.runsDir}/${parsed.shiftId}/stopped.json`;
if (existsSync(stoppedPath)) unlinkSync(stoppedPath);
const supervisor = superviseShift({
  runsDir: config.runsDir,
  shiftId: parsed.shiftId,
  childArgv: [SHIFT_BIN, ...shiftArgv(parsed)],
  onLog: printLine,
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => supervisor.stop(signal));
supervisor.done.then(
  (code) => {
    try {
      const dashboardPath = `${config.runsDir}/${parsed.shiftId}/dashboard.html`;
      if (!existsSync(dashboardPath)) {
        const html = generateDashboard({ shiftId: parsed.shiftId, runsDir: config.runsDir });
        writeFileSync(dashboardPath, html);
      }
    } catch (error) {
      console.error(`dashboard generation skipped: ${error?.message ?? error}`);
    }
    process.exit(code);
  },
  (err) => {
    console.error(`night-shift failed: ${err?.message ?? err}`);
    process.exit(1);
  },
);
