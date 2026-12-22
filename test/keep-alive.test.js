import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

test("night-shift-once.sh decisions", async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-keepalive-'));
  const orphanPidFile = join(tmp, 'no_pid_node.pid');
  try {
    const fakeBinDir = join(tmp, 'bin');
    await mkdir(fakeBinDir, { recursive: true });
    const logFile = join(tmp, 'node_called.log');
    const fakeNode = join(fakeBinDir, 'node');
    await writeFile(
      fakeNode,
      `#!/usr/bin/env bash
echo "node called: $@" >> "${logFile}"
for arg in "$@"; do
  case "$arg" in
    --shift-id=*) SHIFT_ID="\${arg#*=}" ;;
  esac
done
if [ -z "$SHIFT_ID" ]; then
  for ((i=1; i<=$#; i++)); do
    if [ "\${!i}" = "--shift-id" ]; then
      j=$((i+1))
      SHIFT_ID="\${!j}"
      break
    fi
  done
fi
if [ -n "$SHIFT_ID" ] && [ -n "$RUNS_DIR" ]; then
  echo $$ > "$RUNS_DIR/$SHIFT_ID/supervisor.pid"
fi
exec tail -f /dev/null -- bin/night-shift.js --shift-id "$SHIFT_ID"
`,
    );
    chmodSync(fakeNode, 0o755);

    const scriptPath = join(process.cwd(), 'scripts/night-shift-once.sh');
    const runsDir = join(tmp, 'runs');
    const shiftId = 'test-shift';
    const shiftDir = join(runsDir, shiftId);
    await mkdir(shiftDir, { recursive: true });

    const env = {
      ...process.env,
      PATH: `${fakeBinDir}:${process.env.PATH}`,
      RUNS_DIR: runsDir,
      HOME: tmp,
      KEEPALIVE_START_TIMEOUT: '1',
    };

    // 1. When done.json exists, script exits 0 without calling fake node
    await writeFile(join(shiftDir, 'done.json'), '{}');
    const res1 = spawnSync('bash', [scriptPath, '--shift-id', shiftId], {
      cwd: tmp,
      env,
    });
    assert.equal(res1.status, 0);
    assert.equal(existsSync(logFile), false);

    // Remove done.json
    await rm(join(shiftDir, 'done.json'));

    // 2. A live unrelated PID is stale; PID reuse must not suppress a new crew.
    const unrelated = spawn('sleep', ['30']);
    await writeFile(join(shiftDir, 'supervisor.pid'), `${unrelated.pid}\n`);
    const res2 = spawnSync('bash', [scriptPath, '--shift-id', shiftId], {
      cwd: tmp,
      env,
    });
    assert.equal(res2.status, 0);
    assert.equal(existsSync(logFile), true);
    assert.match(res2.stdout.toString(), /ignoring stale supervisor pid/);
    unrelated.kill('SIGTERM');
    const firstFakePid = Number(readFileSync(join(shiftDir, 'supervisor.pid'), 'utf8'));
    process.kill(firstFakePid, 'SIGTERM');
    await new Promise((r) => setTimeout(r, 100));

    // A stopped crew stays stopped until an explicit resume, and resume is not passed to node.
    await rm(logFile, { force: true });
    await writeFile(join(shiftDir, 'stopped.json'), JSON.stringify({ kind: 'human', reason: 'Stopped by a human; not restarting' }));
    const stopped = spawnSync('bash', [scriptPath, '--shift-id', shiftId], { cwd: tmp, env });
    assert.equal(stopped.status, 0);
    assert.match(stopped.stdout.toString(), /Nothing started; use --resume to resume/);
    assert.equal(existsSync(logFile), false);
    const resumed = spawnSync('bash', [scriptPath, '--shift-id', shiftId, '--resume'], { cwd: tmp, env });
    assert.equal(resumed.status, 0);
    assert.doesNotMatch(readFileSync(logFile, 'utf8'), /--resume/);
    const resumedPid = Number(readFileSync(join(shiftDir, 'supervisor.pid'), 'utf8'));
    try { process.kill(resumedPid, 'SIGTERM'); } catch {}
    await new Promise((r) => setTimeout(r, 100));

    // 3. An exact live supervisor identity blocks a second launch, while a prefix-sharing ID does not.
    await rm(logFile, { force: true });
    const exactSupervisor = spawn(process.execPath, [
      '-e', 'setInterval(() => {}, 1000)', join(process.cwd(), 'bin/night-shift.js'), '--shift-id', shiftId,
    ]);
    await writeFile(join(shiftDir, 'supervisor.pid'), `${exactSupervisor.pid}\n`);
    const exact = spawnSync('bash', [scriptPath, '--shift-id', shiftId], { cwd: tmp, env });
    assert.equal(exact.status, 0);
    assert.equal(existsSync(logFile), false);
    exactSupervisor.kill('SIGTERM');

    const prefixSupervisor = spawn(process.execPath, [
      '-e', 'setInterval(() => {}, 1000)', join(process.cwd(), 'bin/night-shift.js'), '--shift-id', `${shiftId}-2`,
    ]);
    await writeFile(join(shiftDir, 'supervisor.pid'), `${prefixSupervisor.pid}\n`);
    const prefix = spawnSync('bash', [scriptPath, '--shift-id', shiftId], { cwd: tmp, env });
    assert.equal(prefix.status, 0);
    assert.equal(existsSync(logFile), true);
    assert.match(prefix.stdout.toString(), /ignoring stale supervisor pid/);
    prefixSupervisor.kill('SIGTERM');
    const prefixFakePid = Number(readFileSync(join(shiftDir, 'supervisor.pid'), 'utf8'));
    process.kill(prefixFakePid, 'SIGTERM');

    // 4. When supervisor.pid holds a dead PID and done.json is missing, script invokes node and waits for live pid
    await writeFile(join(shiftDir, 'supervisor.pid'), '999999\n');
    const res3 = spawnSync('bash', [scriptPath, '--shift-id', shiftId], {
      cwd: tmp,
      env,
    });
    assert.equal(res3.status, 0);
    assert.match(res3.stdout.toString(), /\[keep-alive\] crew started \(supervisor pid/);

    let called = false;
    for (let i = 0; i < 10; i++) {
      if (existsSync(logFile)) {
        called = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(called, true);
    const res3Pid = Number(readFileSync(join(shiftDir, 'supervisor.pid'), 'utf8'));
    process.kill(res3Pid, 'SIGTERM');

    // 4. When node never writes supervisor.pid, script times out and exits 1
    const fakeNoPidNode = join(fakeBinDir, 'node');
    await writeFile(
      fakeNoPidNode,
      `#!/usr/bin/env bash\necho "node called without writing pid: $@" >> "${logFile}"\necho $$ > "${orphanPidFile}"\nexec tail -f /dev/null -- bin/night-shift.js --shift-id "$SHIFT_ID"\n`,
    );
    await rm(join(shiftDir, 'supervisor.pid'), { force: true });

    const res4 = spawnSync('bash', [scriptPath, '--shift-id', shiftId], {
      cwd: tmp,
      env: {
        ...env,
        KEEPALIVE_START_TIMEOUT: '0.5',
      },
    });
    assert.equal(res4.status, 1);
    assert.match(res4.stdout.toString(), /\[keep-alive\] crew did not start within 0.5s; see/);
  } finally {
    try {
      const pid = Number(readFileSync(join(tmp, 'runs', 'test-shift', 'supervisor.pid'), 'utf8'));
      if (pid) process.kill(pid, 'SIGTERM');
    } catch {}
    try {
      const orphanPid = Number(readFileSync(orphanPidFile, 'utf8'));
      if (orphanPid) process.kill(orphanPid, 'SIGTERM');
    } catch {}
    await rm(tmp, { recursive: true, force: true });
  }
});

test("night-shift-once.sh night.env parser", async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-env-parser-'));
  try {
    const fakeBinDir = join(tmp, 'bin');
    await mkdir(fakeBinDir, { recursive: true });
    const fakeNode = join(fakeBinDir, 'node');

    await writeFile(
      fakeNode,
      `#!/usr/bin/env bash
for arg in "$@"; do
  case "$arg" in
    --shift-id=*) SHIFT_ID="\${arg#*=}" ;;
  esac
done
if [ -z "$SHIFT_ID" ]; then
  for ((i=1; i<=$#; i++)); do
    if [ "\${!i}" = "--shift-id" ]; then
      j=$((i+1))
      SHIFT_ID="\${!j}"
      break
    fi
  done
fi
if [ -n "$SHIFT_ID" ] && [ -n "$RUNS_DIR" ]; then
  echo $$ > "$RUNS_DIR/$SHIFT_ID/supervisor.pid"
fi
printf "%s" "$TIRION_BUILD_PROVIDER_PROFILE" > "${tmp}/val_TIRION_BUILD_PROVIDER_PROFILE"
printf "%s" "$TIRION_MODEL" > "${tmp}/val_TIRION_MODEL"
printf "%s" "$TIRION_MAX_REQUESTS" > "${tmp}/val_TIRION_MAX_REQUESTS"
printf "%s" "$MAX_SHIFT_USD" > "${tmp}/val_MAX_SHIFT_USD"
printf "%s" "$TZ" > "${tmp}/val_TZ"
printf "%s" "$TARGETS_JSON" > "${tmp}/val_TARGETS_JSON"
printf "%s" "$DISALLOWED_KEY" > "${tmp}/val_DISALLOWED_KEY"
printf "%s" "$SECRET_TOKEN" > "${tmp}/val_SECRET_TOKEN"
exec tail -f /dev/null -- bin/night-shift.js --shift-id "$SHIFT_ID"
`,
    );
    chmodSync(fakeNode, 0o755);

    const envFile = join(tmp, 'night.env');
    const commandExecCheckFile = join(tmp, 'should_not_exist');
    await writeFile(
      envFile,
      `
# This is a comment
  # Comment with leading spaces

TIRION_BUILD_PROVIDER_PROFILE=google
TIRION_MODEL=gemini=3.5=flash
TIRION_MAX_REQUESTS=25
MAX_SHIFT_USD=$(touch ${commandExecCheckFile})
TZ="Asia/Kolkata"
TARGETS_JSON=config/targets.json
DISALLOWED_KEY=secret123
SECRET_TOKEN=abc
`,
    );

    const scriptPath = join(process.cwd(), 'scripts/night-shift-once.sh');
    const runsDir = join(tmp, 'runs');
    const shiftId = 'env-test-shift';

    const res = spawnSync('bash', [scriptPath, '--shift-id', shiftId], {
      cwd: tmp,
      env: {
        ...process.env,
        PATH: `${fakeBinDir}:${process.env.PATH}`,
        NIGHT_ENV: envFile,
        RUNS_DIR: runsDir,
        HOME: tmp,
      },
    });

    assert.equal(res.status, 0);

    const readVal = (name) => {
      const p = join(tmp, `val_${name}`);
      return existsSync(p) ? readFileSync(p, 'utf8') : '';
    };

    // Give detached node a tiny moment to run in background
    for (let i = 0; i < 10; i++) {
      if (existsSync(join(tmp, 'val_TIRION_BUILD_PROVIDER_PROFILE'))) {
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    assert.equal(readVal('TIRION_BUILD_PROVIDER_PROFILE'), 'google');
    assert.equal(readVal('TIRION_MODEL'), 'gemini=3.5=flash');
    assert.equal(readVal('TIRION_MAX_REQUESTS'), '25');
    assert.equal(readVal('MAX_SHIFT_USD'), `$(touch ${commandExecCheckFile})`);
    assert.equal(readVal('TZ'), 'Asia/Kolkata');
    assert.equal(readVal('TARGETS_JSON'), 'config/targets.json');
    assert.equal(readVal('DISALLOWED_KEY'), '');
    assert.equal(readVal('SECRET_TOKEN'), '');

    assert.equal(existsSync(commandExecCheckFile), false);

    const stderrStr = res.stderr ? res.stderr.toString() : '';
    assert.match(stderrStr, /Ignored key 'DISALLOWED_KEY'/);
    assert.match(stderrStr, /Ignored key 'SECRET_TOKEN'/);
  } finally {
    try {
      const pid = Number(readFileSync(join(tmp, 'runs', 'env-test-shift', 'supervisor.pid'), 'utf8'));
      if (pid) process.kill(pid, 'SIGTERM');
    } catch {}
    await rm(tmp, { recursive: true, force: true });
  }
});

test('keep-night-alive.ps1 checks stopped.json through WSL and resumes only once', () => {
  const ps = readFileSync(join(process.cwd(), 'scripts/keep-night-alive.ps1'), 'utf8');
  assert.match(ps, /wsl\.exe[^\n]+test -f \$stoppedPath/);
  assert.doesNotMatch(ps, /Test-Path \$stoppedPath/);
  assert.match(ps, /\$Resume -and \$firstIteration/);
  assert.match(ps, /\$resumeArg = if \(\$Resume -and \$firstIteration\)/);
  assert.match(ps, /\$firstIteration = \$false/);
});
