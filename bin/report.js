#!/usr/bin/env node
// Rebuilds (or builds) the morning report for a finished shift.
// Usage: node bin/report.js --shift-id ID [--no-pr]
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { openRunDir } from '../src/run/run-dir.js';
import { writeShiftReport } from '../src/report/report.js';

export function parseReportArgs(argv) {
  let shiftId = null;
  let openPr = true;
  let chronicler = undefined;
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (raw === '--shift-id') {
      shiftId = argv[++i];
    } else if (raw.startsWith('--shift-id=')) {
      shiftId = raw.slice('--shift-id='.length);
    } else if (raw === '--no-pr') {
      openPr = false;
    } else if (raw === '--no-chronicler') {
      chronicler = false;
    } else if (raw === '--chronicler') {
      chronicler = true;
    } else if (!raw.startsWith('-') && !shiftId) {
      shiftId = raw;
    } else {
      throw new Error(`Unknown argument: ${raw}\nUsage: node bin/report.js --shift-id ID [--no-pr] [--no-chronicler]`);
    }
  }
  if (!shiftId) {
    throw new Error('Usage: node bin/report.js --shift-id ID [--no-pr] [--no-chronicler]');
  }
  return { shiftId, openPr, chronicler };
}

async function main() {
  const { shiftId, openPr, chronicler } = parseReportArgs(process.argv.slice(2));
  const config = loadConfig();
  const shiftDir = join(config.runsDir, shiftId);
  if (!existsSync(shiftDir)) {
    throw new Error(`Shift directory ${shiftDir} does not exist`);
  }
  const shift = openRunDir({ runsDir: config.runsDir, runId: shiftId });
  const log = (event, messageText, details) => {
    console.log(`report ${event}: ${messageText}`);
    shift.log('report', event, messageText, details);
  };
  const result = await writeShiftReport({ config, shiftDir, shiftId, log, openPr, chronicler });
  if (!result.reportPath) {
    throw new Error(`Morning report failed for shift ${shiftId}`);
  }
  console.log(`Report written to ${result.reportPath}`);
}

if (process.argv[1] && process.argv[1].endsWith('report.js')) {
  main().catch((err) => {
    console.error(`report failed: ${err?.message ?? err}`);
    process.exitCode = 1;
  });
}
