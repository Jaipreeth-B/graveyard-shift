import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHIFT_ID = '2026-12-23T2200-shift';
const bin = (name) => fileURLToPath(new URL(`../bin/${name}`, import.meta.url));

/** A live process whose command line looks like the real crew for this shift. */
function liveCrew(dir, script) {
  mkdirSync(join(dir, 'bin'), { recursive: true });
  const path = join(dir, 'bin', script);
  writeFileSync(path, 'setInterval(() => {}, 1000);\n');
  return spawn(process.execPath, [path, '--shift-id', SHIFT_ID], { stdio: 'ignore' });
}

function start(script, dir) {
  return spawnSync(process.execPath, [bin(script), '--shift-id', SHIFT_ID], {
    encoding: 'utf8', timeout: 20000, env: { ...process.env, HOME: dir, RUNS_DIR: join(dir, 'runs'), SONAR_TOKEN: 'test-token' },
  });
}

test('a second crew leaves the live crew\'s worker.pid alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-guard-'));
  const crew = liveCrew(dir, 'shift.js');
  try {
    const shiftDir = join(dir, 'runs', SHIFT_ID);
    mkdirSync(shiftDir, { recursive: true });
    for (const name of ['lock', 'worker.pid']) writeFileSync(join(shiftDir, name), `${crew.pid}\n`);
    const second = start('shift.js', dir);
    assert.equal(second.status, 3, second.stderr);
    assert.match(second.stderr, /another crew is working on this shift/);
    // kill-drill.js kills the pid in this file, so it must keep naming the crew that is really running.
    assert.equal(readFileSync(join(shiftDir, 'worker.pid'), 'utf8').trim(), String(crew.pid));
  } finally {
    crew.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a second supervisor leaves the live supervisor\'s pid file and stop marker alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-guard-'));
  const supervisor = liveCrew(dir, 'night-shift.js');
  try {
    const shiftDir = join(dir, 'runs', SHIFT_ID);
    mkdirSync(shiftDir, { recursive: true });
    writeFileSync(join(shiftDir, 'supervisor.pid'), `${supervisor.pid}\n`);
    writeFileSync(join(shiftDir, 'lock'), `${supervisor.pid}\n`);
    writeFileSync(join(shiftDir, 'stopped.json'), '{}\n');
    writeFileSync(join(shiftDir, 'drill.json'), '{"passed":false}\n'); // never reach real work if the guard fails
    const second = start('night-shift.js', dir);
    assert.equal(second.status, 3, second.stderr);
    assert.match(second.stderr, /already running/);
    // README: stop the night with `kill $(cat runs/<shift>/supervisor.pid)`.
    assert.equal(readFileSync(join(shiftDir, 'supervisor.pid'), 'utf8').trim(), String(supervisor.pid));
    assert.equal(existsSync(join(shiftDir, 'stopped.json')), true);
  } finally {
    supervisor.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  }
});
