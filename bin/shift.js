#!/usr/bin/env node
// Runs (or resumes) one night shift: many crash-safe fixes, a refuse-list and a fixed deadline.
// Usage: node bin/shift.js [--shift-id ID] [--hours 6.5] [--max-fixes N] [--retry-refused] [--no-staging-scan]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, readToken } from '../src/config.js';
import { createSonarClient } from '../src/sonar/client.js';
import { createSonarMcpReader } from '../src/crew/scout.js';
import { openRunDir } from '../src/run/run-dir.js';
import { parseShiftArgs } from '../src/shift/args.js';
import { createSonarProbe } from '../src/shift/connection.js';
import { isPidAlive, runShift, ShiftLockedError } from '../src/shift/shift.js';
import { LOCKED_EXIT_CODE } from '../src/shift/supervisor.js';

const printLine = (entry) => console.log(`${entry.at.slice(11, 19)} ${entry.role.padEnd(7)} ${entry.message}`);

async function main() {
  const { shiftId, options } = parseShiftArgs(process.argv.slice(2));
  const config = loadConfig();
  const shift = openRunDir({ runsDir: config.runsDir, runId: shiftId });
  if (shift.isDone()) {
    console.log(`Shift ${shiftId} already finished (${shift.paths.done}); nothing to do.`);
    return 0;
  }
  mkdirSync(shift.paths.dir, { recursive: true });
  // Check the lock before writing worker.pid, so the file keeps naming the crew that is really running.
  const lockPath = join(shift.paths.dir, 'lock');
  const holder = existsSync(lockPath) ? Number.parseInt(readFileSync(lockPath, 'utf8').trim(), 10) : null;
  if (holder !== process.pid && isPidAlive(holder, 'bin/shift.js', shiftId)) throw new ShiftLockedError(holder);
  writeFileSync(join(shift.paths.dir, 'worker.pid'), `${process.pid}\n`);

  const token = readToken(config);
  const deps = {
    token,
    sonarClient: createSonarClient({ host: config.sonarHost, token }),
    sonarIsUp: createSonarProbe({ host: config.sonarHost }),
    mcpReader: createSonarMcpReader({ url: config.sonarMcpUrl, token, organization: config.sonarOrg }),
    onLog: printLine,
  };
  const result = await runShift({ config, deps, shiftId, options });
  const c = result.counts ?? {};
  console.log('');
  console.log(`Shift ${shiftId}: ${result.status} (${result.stopReason ?? '-'})`);
  console.log(`  proven ${c.proven ?? 0}, refused ${c.refused ?? 0}, crew errors ${c.crewErrors ?? 0}, fixes ${c.fixes ?? 0}`);
  return 0;
}

main().then(
  (code) => { process.exitCode = code; },
  (err) => {
    console.error(`shift failed: ${err?.message ?? err}`);
    process.exitCode = err instanceof ShiftLockedError ? LOCKED_EXIT_CODE : 1;
  },
);
