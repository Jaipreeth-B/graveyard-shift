#!/usr/bin/env node

import { readRefuseList, refuseListPath, writeJsonFileAtomic } from '../src/shift/refuse-list.js';

function parseArgs(args) {
  const [subcommand, ...rest] = args;
  const options = { subcommand, runsDir: 'runs', shift: null, reasonContains: null };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--runs-dir' && rest[i + 1]) {
      options.runsDir = rest[++i];
    } else if (arg === '--shift' && rest[i + 1]) {
      options.shift = rest[++i];
    } else if (arg === '--reason-contains' && rest[i + 1]) {
      options.reasonContains = rest[++i];
    }
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const { subcommand, runsDir, shift, reasonContains } = options;

  if (subcommand === 'list') {
    const list = readRefuseList(runsDir);
    const keys = Object.keys(list.issues);
    console.log(`Refuse list (${keys.length} entries):`);
    for (const [key, entry] of Object.entries(list.issues)) {
      console.log(`- ${key} (${entry.shiftId}): ${entry.rule} ${entry.file}:${entry.line} — ${entry.reason}`);
    }
  } else if (subcommand === 'forget') {
    if (!shift || !reasonContains) {
      console.error('Usage: node bin/refuse-list.js forget --shift <id> --reason-contains <text> [--runs-dir <dir>]');
      process.exit(1);
    }
    const list = readRefuseList(runsDir);
    const removed = [];
    for (const [key, entry] of Object.entries(list.issues)) {
      const matchShift = entry.shiftId === shift || (entry.fix && entry.fix.startsWith(shift));
      const matchReason = typeof entry.reason === 'string' && entry.reason.includes(reasonContains);
      if (matchShift && matchReason) {
        delete list.issues[key];
        removed.push({ key, ...entry });
      }
    }
    if (removed.length > 0) {
      writeJsonFileAtomic(refuseListPath(runsDir), list);
      console.log(`Removed ${removed.length} entries matching shift "${shift}" and reason containing "${reasonContains}":`);
      for (const item of removed) {
        console.log(`- Forgot ${item.key} (${item.fix}): ${item.reason}`);
      }
    } else {
      console.log(`No entries matched shift "${shift}" and reason containing "${reasonContains}".`);
    }
  } else {
    console.error('Usage: node bin/refuse-list.js <list|forget> [options]');
    process.exit(1);
  }
}

main();
