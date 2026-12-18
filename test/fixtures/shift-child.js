#!/usr/bin/env node
// Supervisor / kill-drill test helper: a stand-in for bin/shift.js.
// Usage: node shift-child.js <shiftDir> <die-once|die-always|wait|locked|orphan-once>
//   die-once:   SIGKILLs itself on its first start; on the next start writes <shiftDir>/done.json and exits 0.
//   die-always: SIGKILLs itself on every start.
//   wait:       writes <shiftDir>/ready and waits until it gets a signal.
//   locked:     exits with code 3 (another crew holds the lock).
//   orphan-once: on its first start spawns a long-running grandchild (same process group), writes its pid to
//               <shiftDir>/grandchild.pid and SIGKILLs itself; on the next start behaves like die-once.
// Every start appends a line to <shiftDir>/starts.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const [shiftDir, mode] = process.argv.slice(2);
// `node --test` also loads every .js file under test/; without arguments this is that load, not a child run.
if (!shiftDir) process.exit(0);
mkdirSync(shiftDir, { recursive: true });
const startsPath = join(shiftDir, 'starts');
appendFileSync(startsPath, `${process.pid}\n`);
const starts = readFileSync(startsPath, 'utf8').split('\n').filter(Boolean).length;

if (mode === 'orphan-once' && starts === 1) {
  const grandchild = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
  writeFileSync(join(shiftDir, 'grandchild.pid'), `${grandchild.pid}\n`);
  process.kill(process.pid, 'SIGKILL');
} else if (mode === 'die-always' || (mode === 'die-once' && starts === 1)) {
  process.kill(process.pid, 'SIGKILL');
} else if (mode === 'die-once' || mode === 'orphan-once') {
  writeFileSync(join(shiftDir, 'done.json'), '{}\n');
  process.exit(0);
} else if (mode === 'locked') {
  process.exit(3);
} else {
  writeFileSync(join(shiftDir, 'ready'), `${process.pid}\n`);
  setInterval(() => {}, 1000);
}
