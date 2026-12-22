import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, cp, mkdtemp, readFile, symlink, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ONCE = join(ROOT, 'scripts', 'night-shift-once.sh');

function alive(pid) {
  try {
    const stat = readStat(pid);
    return stat !== 'Z';
  } catch {
    return false;
  }
}

function readStat(pid) {
  const text = readFileSync(`/proc/${pid}/stat`, 'utf8');
  return text.slice(text.lastIndexOf(') ') + 2).split(' ')[0];
}

async function poll(check, timeout = 5000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('timed out waiting for process state');
}

function runOnce(root, shiftId, env, args = []) {
  const child = spawn('bash', [join(root, 'scripts', 'night-shift-once.sh'), '--shift-id', shiftId, ...args], {
    cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (data) => { stdout += data; });
  child.stderr.on('data', (data) => { stderr += data; });
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, done };
}

async function prepare(kind) {
  const root = await mkdtemp(join(tmpdir(), `gs-stop-${kind}-`));
  await Promise.all(['src', 'scripts', 'config'].map((name) => cp(join(ROOT, name), join(root, name), { recursive: true })));
  await mkdir(join(root, 'bin'), { recursive: true });
  await Promise.all(['night-shift.js', 'dashboard.js'].map((name) => cp(join(ROOT, 'bin', name), join(root, 'bin', name))));
  await cp(join(ROOT, 'package.json'), join(root, 'package.json'));
  await symlink(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
  await writeFile(join(root, 'bin', 'shift.js'), '#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n');
  await chmod(join(root, 'bin', 'shift.js'), 0o755);
  const runsDir = join(root, 'runs');
  await mkdir(runsDir);
  const env = { RUNS_DIR: runsDir, NIGHT_ENV: '/dev/null', KEEPALIVE_START_TIMEOUT: '5' };
  if (kind === 'systemctl') {
    const fake = join(root, 'fake-bin');
    const fakeSystemctl = join(fake, 'systemctl');
    await mkdir(fake);
    await writeFile(fakeSystemctl, '#!/usr/bin/env bash\nprintf stopping\nexit 1\n');
    await chmod(fakeSystemctl, 0o755);
    env.PATH = `${fake}:${process.env.PATH}`;
    const supervisorPath = join(root, 'src', 'shift', 'supervisor.js');
    const original = await readFile(supervisorPath, 'utf8');
    const replacement = original.replace("export const SYSTEMCTL_PATH = '/usr/bin/systemctl';", `export const SYSTEMCTL_PATH = '${fakeSystemctl}';`);
    assert.notEqual(replacement, original);
    assert.match(replacement, new RegExp(`SYSTEMCTL_PATH = '${fakeSystemctl.replaceAll('/', '\\/')}'`));
    await writeFile(supervisorPath, replacement);
  }
  return { root, runsDir, env, started: new Set() };
}

async function pidFor(runsDir, shiftId) {
  return Number((await readFile(join(runsDir, shiftId, 'supervisor.pid'), 'utf8')).trim());
}

async function childrenOf(pid) {
  try { return (await readFile(`/proc/${pid}/task/${pid}/children`, 'utf8')).trim().split(/\s+/).filter(Boolean).map(Number); }
  catch { return []; }
}

async function killGroup(pid, signal = 'SIGKILL') {
  try { process.kill(-pid, signal); } catch {}
}

async function trackCrew(pid, started) {
  await poll(() => alive(pid));
  await poll(async () => {
    const crew = await childrenOf(pid);
    if (!crew.length) return false;
    started.push(...crew);
    return true;
  });
}

async function caseRun(kind, signal, resume) {
  const h = await prepare(kind);
  const shiftId = `2026-12-23T000${kind === 'term' ? '1' : kind === 'kill' ? '2' : '3'}-keepalive`;
  const started = [];
  const cleanup = async () => {
    for (const pid of started.reverse()) await killGroup(pid);
    await rm(h.root, { recursive: true, force: true });
  };
  try {
    const first = runOnce(h.root, shiftId, h.env);
    const firstResult = await first.done;
    assert.equal(firstResult.code, 0, firstResult.stderr);
    const supervisorPid = await pidFor(h.runsDir, shiftId);
    started.push(supervisorPid);
    await trackCrew(supervisorPid, started);
    const crew = [...started].filter((pid) => pid !== supervisorPid);
    if (signal === 'SIGKILL') {
      await killGroup(supervisorPid, 'SIGKILL');
      for (const pid of crew) await killGroup(pid, 'SIGKILL');
      await poll(() => !alive(supervisorPid));
      assert.equal(existsSync(join(h.runsDir, shiftId, 'stopped.json')), false);
      const restarted = runOnce(h.root, shiftId, h.env);
      const result = await restarted.done;
      assert.equal(result.code, 0, result.stderr);
      const newPid = await pidFor(h.runsDir, shiftId);
      started.push(newPid);
      await trackCrew(newPid, started);
      assert.notEqual(newPid, supervisorPid);
      return;
    }
    process.kill(supervisorPid, signal);
    await poll(() => !alive(supervisorPid));
    if (kind === 'term') {
      await poll(() => existsSync(join(h.runsDir, shiftId, 'stopped.json')));
      const stopped = JSON.parse(await readFile(join(h.runsDir, shiftId, 'stopped.json'), 'utf8'));
      assert.equal(stopped.kind, 'human');
      const same = await pidFor(h.runsDir, shiftId);
      assert.equal(same, supervisorPid);
      const blocked = runOnce(h.root, shiftId, h.env);
      assert.equal((await blocked.done).code, 0);
      assert.equal(await pidFor(h.runsDir, shiftId), supervisorPid);
      assert.equal(alive(supervisorPid), false);
      const resumed = runOnce(h.root, shiftId, h.env, ['--resume']);
      assert.equal((await resumed.done).code, 0);
      const newPid = await pidFor(h.runsDir, shiftId);
      started.push(newPid);
      await trackCrew(newPid, started);
      assert.notEqual(newPid, supervisorPid);
      assert.equal(existsSync(join(h.runsDir, shiftId, 'stopped.json')), false);
    } else {
      assert.equal(existsSync(join(h.runsDir, shiftId, 'stopped.json')), false);
      const restarted = runOnce(h.root, shiftId, h.env);
      assert.equal((await restarted.done).code, 0);
      const newPid = await pidFor(h.runsDir, shiftId);
      started.push(newPid);
      await trackCrew(newPid, started);
      assert.notEqual(newPid, supervisorPid);
    }
  } finally {
    await cleanup();
  }
}

test('real keep-alive stop, crash recovery and shutdown handling run concurrently', async () => {
  await Promise.all([
    caseRun('term', 'SIGTERM', true),
    caseRun('kill', 'SIGKILL', false),
    caseRun('systemctl', 'SIGTERM', false),
  ]);
});
