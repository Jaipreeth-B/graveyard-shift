#!/usr/bin/env node
// The planned, labelled kill: SIGKILLs the shift crew after the nth <event> line to prove crash recovery.
// Usage: node bin/kill-drill.js --shift-id ID --after-event surgeon.fixed [--nth 1] [--delay-seconds 5]
import { loadConfig } from '../src/config.js';
import { assertRunId } from '../src/run/run-dir.js';
import { runKillDrill } from '../src/shift/kill-drill.js';

const USAGE = 'Usage: node bin/kill-drill.js --shift-id ID --after-event surgeon.fixed [--nth 1] [--delay-seconds 5]';
const printLine = (entry) => console.log(`${entry.at.slice(11, 19)} ${entry.role.padEnd(7)} ${entry.message}`);

function parseArgs(argv) {
  const out = { nth: 1, delaySeconds: 5 };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    const eq = raw.indexOf('=');
    const name = eq === -1 ? raw : raw.slice(0, eq);
    const value = eq === -1 ? argv[++i] : raw.slice(eq + 1);
    if (name === '--shift-id') out.shiftId = assertRunId(value);
    else if (name === '--after-event') out.afterEvent = value;
    else if (name === '--nth') out.nth = Number(value);
    else if (name === '--delay-seconds') out.delaySeconds = Number(value);
    else throw new Error(`Unknown argument: ${raw}\n${USAGE}`);
  }
  if (!out.shiftId || !out.afterEvent) throw new Error(USAGE);
  if (!Number.isInteger(out.nth) || out.nth < 1) throw new Error(`--nth needs a whole number >= 1\n${USAGE}`);
  if (!Number.isFinite(out.delaySeconds) || out.delaySeconds < 0) throw new Error(`--delay-seconds needs a number >= 0\n${USAGE}`);
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { runsDir } = loadConfig();
  console.log(`Kill drill armed: waiting for ${args.afterEvent} #${args.nth} in shift ${args.shiftId}`);
  const { pid } = await runKillDrill({ runsDir, ...args, onLog: printLine });
  console.log(`Kill drill done: SIGKILL sent to crew pid ${pid}`);
  return 0;
}

main().then(
  (code) => { process.exitCode = code; },
  (err) => {
    console.error(`kill-drill failed: ${err?.message ?? err}`);
    process.exitCode = 1;
  },
);
