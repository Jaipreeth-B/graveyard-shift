import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { isPidAlive, runShift, ShiftLockedError } from '../src/shift/shift.js';

const shiftId = '2026-12-22T0100-lock-test';
const workerScript = join(process.cwd(), 'bin/shift.js');

function realCrew(script, id) {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', script, '--shift-id', id]);
}

async function runWithLock(holder, expectedLocked) {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-lock-'));
  try {
    const shiftDir = join(runsDir, shiftId);
    await mkdir(shiftDir, { recursive: true });
    await writeFile(join(shiftDir, 'lock'), `${holder.pid}\n`);
    assert.equal(isPidAlive(holder.pid, 'bin/shift.js', holder.shiftId ?? shiftId), expectedLocked);

    const config = loadConfig({
      HOME: '/home/x', RUNS_DIR: runsDir, OPEN_PR: '0',
      TARGET_DIR: '/home/x/ns-work/validator.js', OMEGA_BIN: join(runsDir, 'missing-omega'),
    });
    const logs = [];
    const operation = runShift({
      config,
      shiftId,
      options: { stagingScan: false },
      deps: {
        onLog: (entry) => logs.push(entry),
        runOneFix: async () => ({ state: { steps: { scout_pick: { issue: null, candidates: 0 } } } }),
        runDrill: async () => ({ passed: true, items: [], badFixes: [], counts: {} }),
        git: () => '',
        report: false,
      },
    });
    if (expectedLocked) {
      await assert.rejects(operation, (err) => err instanceof ShiftLockedError);
    } else {
      const result = await operation;
      assert.equal(result.status, 'finished');
      assert.ok(logs.some((entry) => entry.event === 'shift.stale_lock'));
    }
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
}

test('shift lock distinguishes unrelated, exact, and prefix-sharing worker identities', async () => {
  const unrelated = spawn('sleep', ['30']);
  const exact = realCrew(workerScript, shiftId);
  const prefix = realCrew(workerScript, `${shiftId}-2`);
  try {
    await runWithLock(unrelated, false);
    unrelated.shiftId = shiftId;
    await runWithLock(exact, true);
    exact.shiftId = shiftId;
    await runWithLock(prefix, false);
  } finally {
    unrelated.kill('SIGTERM');
    exact.kill('SIGTERM');
    prefix.kill('SIGTERM');
  }
});

test('isPidAlive rejects invalid PIDs before checking process identity', () => {
  assert.equal(isPidAlive(0), false);
  assert.equal(isPidAlive(-1), false);
  assert.equal(isPidAlive(Number.NaN), false);
});
