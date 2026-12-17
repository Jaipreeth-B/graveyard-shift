#!/usr/bin/env node
// Runs the "one proven fix" workflow once: Scout -> Surgeon (Tirion) -> Prover -> staging.
// Usage: node bin/one-fix.js [--run-id <id>]
import { join } from 'node:path';
import { loadConfig, readToken } from '../src/config.js';
import { createSonarClient } from '../src/sonar/client.js';
import { createSonarMcpReader } from '../src/crew/scout.js';
import { assertRunId, makeRunId, openRunDir } from '../src/run/run-dir.js';
import { runOneFix } from '../src/workflow/one-fix.js';

function parseArgs(argv) {
  let runId;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--run-id') runId = argv[++i];
    else if (arg.startsWith('--run-id=')) runId = arg.slice('--run-id='.length);
    else throw new Error(`Unknown argument: ${arg}\nUsage: node bin/one-fix.js [--run-id <id>]`);
  }
  return { runId: assertRunId(runId ?? makeRunId()) };
}

const printLine = (entry) => console.log(`${entry.at.slice(11, 19)} ${entry.role.padEnd(7)} ${entry.message}`);

function printSummary(result) {
  const { scout_pick: pick, surgeon_fix: fix, prover_prove: verdict, prover_land: landing } = result.state.steps ?? {};
  const issue = pick?.issue;
  console.log('');
  console.log(`Run ${result.runId}: ${result.status}${result.resumed ? ' (resumed)' : ''}`);
  console.log(`  issue:   ${issue ? `${issue.rule} ${issue.file}:${issue.line} (${issue.key})` : 'none'}`);
  console.log(`  fix:     ${fix?.ok ? `${fix.branch} ${fix.commit}` : (fix?.reason ?? '-')}`);
  console.log(`  verdict: ${verdict ? (verdict.proven ? 'proven' : `not proven (${verdict.failedAt ?? '-'}: ${verdict.reason})`) : '-'}`);
  console.log(`  landing: ${landing ? (landing.landed ? `landed on staging ${landing.stagingCommit}` : `${landing.outcome}: ${landing.reason}`) : '-'}`);
}

async function main() {
  const { runId } = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const rd = openRunDir({ runsDir: config.runsDir, runId });
  if (rd.isDone()) {
    console.log(`Run ${runId} already finished (${rd.paths.done}); nothing to do.`);
    return 0;
  }
  process.env.OMEGA_TOOL_JOURNAL_DIR = join(rd.paths.dir, 'journal');

  const token = readToken(config);
  const deps = {
    token,
    sonarClient: createSonarClient({ host: config.sonarHost, token }),
    mcpReader: createSonarMcpReader({ url: config.sonarMcpUrl, token, organization: config.sonarOrg }),
    onLog: printLine,
  };
  const result = await runOneFix({ config, deps, runId });
  if (result.status === 'already-finished') {
    console.log(`Run ${runId} already finished; nothing to do.`);
    return 0;
  }
  printSummary(result);
  return result.status === 'finished' ? 0 : 1;
}

main().then(
  (code) => { process.exitCode = code; },
  (err) => {
    console.error(`one-fix failed: ${err?.message ?? err}`);
    process.exitCode = 1;
  },
);
