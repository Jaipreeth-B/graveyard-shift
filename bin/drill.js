#!/usr/bin/env node
// Runs the fire drill on its own: proving-ground traps, safe controls and deliberately bad fixes.
// Usage: node bin/drill.js [--only T1,T5,C1,B1,B2,B3]
import { join } from 'node:path';
import { loadConfig, readToken } from '../src/config.js';
import { createSonarClient } from '../src/sonar/client.js';
import { makeRunId } from '../src/run/run-dir.js';
import { parseDrillArgs, runDrill } from '../src/drill/drill.js';

const printLine = (entry) => console.log(`${entry.at.slice(11, 19)} ${entry.role.padEnd(7)} ${entry.message}`);

async function main() {
  const { only } = parseDrillArgs(process.argv.slice(2));
  const config = loadConfig();
  const shiftDir = join(config.runsDir, makeRunId(new Date(), 'drill'));
  const token = readToken(config);
  const deps = { token, sonarClient: createSonarClient({ host: config.sonarHost, token }), onLog: printLine };
  const result = await runDrill({ config, deps, shiftDir, options: { only } });
  const c = result.counts;
  console.log('');
  console.log(`Drill ${result.passed ? 'passed' : 'FAILED'} in ${result.seconds}s (${join(shiftDir, 'drill.json')})`);
  console.log(`  traps ${c.traps}: caught or avoided ${c.caughtOrAvoided}, safely fixed ${c.trapsSafelyFixed}, slipped ${c.slipped}`);
  console.log(`  controls proven ${c.controlsProven}/${c.controls}; bad fixes refused ${c.badCaught}/${c.badFixes}`);
  return result.passed ? 0 : 1;
}

main().then(
  (code) => { process.exitCode = code; },
  (err) => {
    console.error(`drill failed: ${err?.message ?? err}`);
    process.exitCode = 1;
  },
);
