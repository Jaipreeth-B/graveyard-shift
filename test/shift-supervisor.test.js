import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { countFixEvents, runKillDrill } from '../src/shift/kill-drill.js';
import { defaultSystemctl, superviseShift } from '../src/shift/supervisor.js';

// test/fixtures/shift-child.js stands in for bin/shift.js: it kills itself, finishes, waits or reports a lock.
const FIXTURE = fileURLToPath(new URL('./fixtures/shift-child.js', import.meta.url));
const SHIFT_ID = 'drill-shift';

const childEnv = () => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
};
const readLines = (path) => readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const starts = (dir) => readFileSync(join(dir, 'starts'), 'utf8').split('\n').filter(Boolean).length;

async function waitFor(check, timeoutMs = 10000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function setup() {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-supervisor-'));
  return { runsDir, shiftDir: join(runsDir, SHIFT_ID) };
}

const supervise = (runsDir, shiftDir, mode, extra = {}) => superviseShift({
  runsDir, shiftId: SHIFT_ID, childArgv: [FIXTURE, shiftDir, mode], delaysMs: [10, 20], env: childEnv(), ...extra,
});

test('supervisor restarts a crew killed with SIGKILL and exits 0 once done.json exists', async () => {
  const { runsDir, shiftDir } = await setup();
  try {
    const code = await supervise(runsDir, shiftDir, 'die-once').done;
    assert.equal(code, 0);
    assert.equal(starts(shiftDir), 2);
    assert.equal(readFileSync(join(shiftDir, 'supervisor.pid'), 'utf8').trim(), String(process.pid));
    const restart = readLines(join(shiftDir, 'log.jsonl')).filter((l) => l.event === 'supervisor.restart');
    assert.equal(restart.length, 1);
    assert.equal(restart[0].role, 'supervisor');
    assert.equal(restart[0].message, 'Crew stopped unexpectedly (signal SIGKILL); restarting in 0.01s, restart 1 of 20');
    assert.match(restart[0].at, /\+05:30$/);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('supervisor sweeps the crashed crew\'s leftover processes before restarting', async () => {
  const { runsDir, shiftDir } = await setup();
  let grandchild;
  try {
    const code = await supervise(runsDir, shiftDir, 'orphan-once').done;
    assert.equal(code, 0);
    assert.equal(starts(shiftDir), 2);
    grandchild = Number(readFileSync(join(shiftDir, 'grandchild.pid'), 'utf8').trim());
    await waitFor(() => !alive(grandchild), 5000);
    const lines = readLines(join(shiftDir, 'log.jsonl'));
    const crewPid = Number(readFileSync(join(shiftDir, 'starts'), 'utf8').split('\n')[0]);
    assert.deepEqual(lines.map((l) => l.event), ['supervisor.sweep', 'supervisor.restart']);
    assert.equal(lines[0].role, 'supervisor');
    assert.equal(lines[0].message,
      `Stopped leftover processes from the crashed crew (process group ${crewPid}) before restarting`);
  } finally {
    if (grandchild && alive(grandchild)) process.kill(grandchild, 'SIGKILL');
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a failing group kill is logged as supervisor.sweep_failed and stop() falls back to child.kill', async () => {
  const { runsDir, shiftDir } = await setup();
  const calls = [];
  const killGroup = (pgid, signal) => {
    calls.push([pgid, signal]);
    throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
  };
  try {
    const sup = supervise(runsDir, shiftDir, 'die-once', { killGroup });
    assert.equal(await sup.done, 0);
    const lines = readLines(join(shiftDir, 'log.jsonl'));
    assert.deepEqual(lines.map((l) => l.event), ['supervisor.sweep_failed', 'supervisor.restart']);
    assert.match(lines[0].message, /^Could not stop leftover processes .*: operation not permitted$/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], 'SIGKILL');

    await rm(join(shiftDir, 'ready'), { force: true });
    const waiting = supervise(runsDir, shiftDir, 'wait', { killGroup });
    await waitFor(() => existsSync(join(shiftDir, 'ready')));
    const childPid = waiting.child.pid;
    waiting.stop('SIGTERM');
    assert.equal(await waiting.done, 143);
    assert.deepEqual(calls.at(-1), [childPid, 'SIGTERM']);
    assert.equal(alive(childPid), false);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('supervisor gives up after the restart limit', async () => {
  const { runsDir, shiftDir } = await setup();
  try {
    const code = await supervise(runsDir, shiftDir, 'die-always', { maxRestarts: 2 }).done;
    assert.equal(code, 1);
    assert.equal(starts(shiftDir), 3);
    const lines = readLines(join(shiftDir, 'log.jsonl'));
    assert.deepEqual(lines.map((l) => l.event), ['supervisor.restart', 'supervisor.restart', 'supervisor.gave_up']);
    assert.match(lines[1].message, /restarting in 0\.02s, restart 2 of 2$/);
    const marker = JSON.parse(readFileSync(join(shiftDir, 'stopped.json'), 'utf8'));
    assert.equal(marker.kind, 'gave_up');
    assert.match(marker.reason, /giving up/);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('supervisor resets identical-failure count after fixes make progress', async () => {
  const { runsDir, shiftDir } = await setup();
  mkdirSync(shiftDir, { recursive: true });
  writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({ fixes: [] }));
  let restartCount = 0;
  try {
    const code = await supervise(runsDir, shiftDir, 'die-always', {
      maxRestarts: 5,
      maxDuplicateFailures: 3,
      onLog: (entry) => {
        if (entry.event === 'supervisor.restart' && ++restartCount === 1) {
          writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({ fixes: [{ runId: 'fix-01' }, { runId: 'fix-02' }] }));
        }
      },
    }).done;
    assert.equal(code, 1);
    assert.equal(starts(shiftDir), 4);
    assert.match(readLines(join(shiftDir, 'log.jsonl')).at(-1).message, /3 times with the same failure/);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('supervisor gives up after three identical crashes without progress', async () => {
  const { runsDir, shiftDir } = await setup();
  mkdirSync(shiftDir, { recursive: true });
  writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({ fixes: [{ runId: 'before-first-crash' }] }));
  try {
    const code = await supervise(runsDir, shiftDir, 'die-always', { maxRestarts: 10, maxDuplicateFailures: 3 }).done;
    assert.equal(code, 1);
    assert.equal(starts(shiftDir), 3);
    const lines = readLines(join(shiftDir, 'log.jsonl'));
    assert.equal(lines.at(-1).event, 'supervisor.gave_up');
    assert.match(lines.at(-1).message, /3 times with the same failure/);
    assert.equal(lines.at(-1).duplicateFailures, 3);
    const marker = JSON.parse(readFileSync(join(shiftDir, 'stopped.json'), 'utf8'));
    assert.equal(marker.kind, 'gave_up');
    assert.match(marker.reason, /same failure/);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a failing exit handler ends the supervisor with code 1 instead of hanging', { timeout: 15000 }, async () => {
  const { runsDir, shiftDir } = await setup();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    // The restart line's log write fails; the supervisor.error line can still be written.
    const failRestart = (entry) => {
      if (entry.event === 'supervisor.restart') throw new Error('disk full');
    };
    assert.equal(await supervise(runsDir, shiftDir, 'die-once', { onLog: failRestart }).done, 1);
    assert.equal(starts(shiftDir), 1);
    const lines = readLines(join(shiftDir, 'log.jsonl'));
    const error = lines.find((l) => l.event === 'supervisor.error');
    assert.equal(error.role, 'supervisor');
    assert.equal(error.message, 'Supervisor failed while handling the crew\'s exit: disk full; not restarting');
    assert.equal(error.error, 'disk full');

    // Every log write fails, supervisor.error included: still exit code 1, no restart, no hang.
    await rm(shiftDir, { recursive: true, force: true });
    const failAll = () => { throw new Error('log unavailable'); };
    assert.equal(await supervise(runsDir, shiftDir, 'die-once', { onLog: failAll }).done, 1);
    assert.equal(starts(shiftDir), 1);

    await new Promise((r) => setImmediate(r));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('supervisor does not restart a crew that cannot get the shift lock', async () => {
  const { runsDir, shiftDir } = await setup();
  try {
    assert.equal(await supervise(runsDir, shiftDir, 'locked').done, 1);
    assert.equal(starts(shiftDir), 1);
    assert.match(readLines(join(shiftDir, 'log.jsonl'))[0].message, /another crew holds the shift lock; not restarting/);
    assert.equal(existsSync(join(shiftDir, 'stopped.json')), false);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('SIGTERM to the supervisor is forwarded to the crew and nothing restarts', async () => {
  const { runsDir, shiftDir } = await setup();
  try {
    const sup = supervise(runsDir, shiftDir, 'wait');
    await waitFor(() => existsSync(join(shiftDir, 'ready')));
    const childPid = sup.child.pid;
    sup.stop('SIGTERM');
    assert.equal(await sup.done, 143);
    assert.equal(starts(shiftDir), 1);
    assert.throws(() => process.kill(childPid, 0));
    const lines = readLines(join(shiftDir, 'log.jsonl'));
    assert.deepEqual(lines.map((l) => [l.event, l.message]), [['supervisor.stopped', 'Stopped by a human; not restarting']]);
    const marker = JSON.parse(readFileSync(join(shiftDir, 'stopped.json'), 'utf8'));
    assert.equal(marker.kind, 'human');
    assert.equal(marker.signal, 'SIGTERM');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('default systemctl detection uses non-empty stdout even for non-zero status', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs-systemctl-'));
  const command = join(dir, 'systemctl');
  const originalPath = process.env.PATH;
  try {
    writeFileSync(command, '#!/bin/sh\nprintf "%s\\n" "$SYSTEMCTL_STATUS"\nexit "$SYSTEMCTL_EXIT"\n');
    chmodSync(command, 0o755);
    process.env.PATH = `${dir}:${originalPath}`;
    process.env.SYSTEMCTL_STATUS = 'stopping';
    process.env.SYSTEMCTL_EXIT = '1';
    assert.equal(await defaultSystemctl(command), 'stopping');
    process.env.SYSTEMCTL_STATUS = 'degraded';
    assert.equal(await defaultSystemctl(command), 'degraded');
  } finally {
    process.env.PATH = originalPath;
    delete process.env.SYSTEMCTL_STATUS;
    delete process.env.SYSTEMCTL_EXIT;
    await rm(dir, { recursive: true, force: true });
  }
});

test('SIGTERM during WSL shutdown does not leave a stopped marker', async () => {
  const { runsDir, shiftDir } = await setup();
  try {
    const sup = supervise(runsDir, shiftDir, 'wait', { systemctl: () => 'stopping' });
    await waitFor(() => existsSync(join(shiftDir, 'ready')));
    sup.stop('SIGTERM');
    assert.equal(await sup.done, 143);
    assert.equal(existsSync(join(shiftDir, 'stopped.json')), false);
    assert.equal(readLines(join(shiftDir, 'log.jsonl'))[0].message, 'System is shutting down; not restarting');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('SIGTERM shutdown detection errors or hangs are treated as human stops', { timeout: 5000 }, async () => {
  for (const systemctl of [() => { throw new Error('systemctl unavailable'); }, () => new Promise(() => {})]) {
    const { runsDir, shiftDir } = await setup();
    const started = Date.now();
    try {
      const sup = supervise(runsDir, shiftDir, 'wait', { systemctl });
      await waitFor(() => existsSync(join(shiftDir, 'ready')));
      sup.stop('SIGTERM');
      assert.equal(await sup.done, 143);
      assert.equal(existsSync(join(shiftDir, 'stopped.json')), true);
      assert.ok(Date.now() - started < 2100);
    } finally {
      await rm(runsDir, { recursive: true, force: true });
    }
  }
});

test('SIGINT during the restart wait ends the supervisor with 130', async () => {
  const { runsDir, shiftDir } = await setup();
  try {
    const sup = supervise(runsDir, shiftDir, 'die-always', { delaysMs: [60000] });
    await waitFor(() => existsSync(join(shiftDir, 'log.jsonl')));
    sup.stop('SIGINT');
    assert.equal(await sup.done, 130);
    assert.equal(starts(shiftDir), 1);
    assert.equal(JSON.parse(readFileSync(join(shiftDir, 'stopped.json'), 'utf8')).kind, 'human');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('kill drill waits for the nth event, writes the labelled drill line and SIGKILLs the crew', async () => {
  const { runsDir, shiftDir } = await setup();
  const child = spawn(process.execPath, [FIXTURE, shiftDir, 'wait'], { env: childEnv(), stdio: 'ignore' });
  try {
    const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve(signal)));
    await waitFor(() => existsSync(join(shiftDir, 'ready')));
    writeFileSync(join(shiftDir, 'worker.pid'), `${child.pid}\n`);
    writeFileSync(join(shiftDir, 'supervisor.pid'), '999999\n');
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    mkdirSync(join(shiftDir, 'fix-02'), { recursive: true });
    const fixed = (n) => `${JSON.stringify({ at: 'x', role: 'surgeon', event: 'surgeon.fixed', message: `fixed ${n}` })}\n`;
    writeFileSync(join(shiftDir, 'fix-01', 'log.jsonl'), fixed(1));

    const drill = runKillDrill({ runsDir, shiftId: SHIFT_ID, afterEvent: 'surgeon.fixed', nth: 2, delaySeconds: 0.05, pollMs: 20 });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(existsSync(join(shiftDir, 'log.jsonl')), false); // still waiting for the 2nd surgeon.fixed
    writeFileSync(join(shiftDir, 'fix-02', 'log.jsonl'), `${fixed(2)}{"half`);
    assert.deepEqual(await drill, { pid: child.pid });
    assert.equal(await exited, 'SIGKILL');
    assert.equal(countFixEvents(shiftDir, 'surgeon.fixed'), 2);

    const [line] = readLines(join(shiftDir, 'log.jsonl'));
    assert.equal(line.role, 'drill');
    assert.equal(line.event, 'drill.kill');
    assert.equal(line.message, `PLANNED DRILL: killing the crew (pid ${child.pid}) with SIGKILL mid-shift to prove crash recovery`);
  } finally {
    child.kill('SIGKILL');
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('kill drill never kills the supervisor', async () => {
  const { runsDir, shiftDir } = await setup();
  try {
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    writeFileSync(join(shiftDir, 'fix-01', 'log.jsonl'), '{"event":"surgeon.fixed"}\n');
    writeFileSync(join(shiftDir, 'worker.pid'), '4242\n');
    writeFileSync(join(shiftDir, 'supervisor.pid'), '4242\n');
    const killed = [];
    await assert.rejects(
      runKillDrill({ runsDir, shiftId: SHIFT_ID, afterEvent: 'surgeon.fixed', delaySeconds: 0, kill: (pid) => killed.push(pid) }),
      /Refusing to kill pid 4242/,
    );
    assert.deepEqual(killed, []);
    await assert.rejects(
      runKillDrill({ runsDir, shiftId: SHIFT_ID, afterEvent: 'prover.verdict', delaySeconds: 0, pollMs: 5, timeoutMs: 30 }),
      /No prover.verdict #1 within 30 ms/,
    );
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});
