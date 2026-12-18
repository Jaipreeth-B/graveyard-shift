import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test("night-shift-once.sh decisions", async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-keepalive-'));
  try {
    const fakeBinDir = join(tmp, 'bin');
    await mkdir(fakeBinDir, { recursive: true });
    const logFile = join(tmp, 'node_called.log');
    const fakeNode = join(fakeBinDir, 'node');
    await writeFile(
      fakeNode,
      `#!/usr/bin/env bash\necho "node called: $@" >> "${logFile}"\n`,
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

    // 2. When supervisor.pid holds a live PID (e.g. process.pid), script exits 0 without calling fake node
    await writeFile(join(shiftDir, 'supervisor.pid'), `${process.pid}\n`);
    const res2 = spawnSync('bash', [scriptPath, '--shift-id', shiftId], {
      cwd: tmp,
      env,
    });
    assert.equal(res2.status, 0);
    assert.equal(existsSync(logFile), false);

    // 3. When supervisor.pid holds a dead PID and done.json is missing, script invokes node
    await writeFile(join(shiftDir, 'supervisor.pid'), '999999\n');
    const res3 = spawnSync('bash', [scriptPath, '--shift-id', shiftId], {
      cwd: tmp,
      env,
    });
    assert.equal(res3.status, 0);
    // Give detached node a tiny moment to run in background
    let called = false;
    for (let i = 0; i < 10; i++) {
      if (existsSync(logFile)) {
        called = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(called, true);
  } finally {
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
printf "%s" "$TIRION_BUILD_PROVIDER_PROFILE" > "${tmp}/val_TIRION_BUILD_PROVIDER_PROFILE"
printf "%s" "$TIRION_MODEL" > "${tmp}/val_TIRION_MODEL"
printf "%s" "$MAX_SHIFT_USD" > "${tmp}/val_MAX_SHIFT_USD"
printf "%s" "$TZ" > "${tmp}/val_TZ"
printf "%s" "$DISALLOWED_KEY" > "${tmp}/val_DISALLOWED_KEY"
printf "%s" "$SECRET_TOKEN" > "${tmp}/val_SECRET_TOKEN"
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
MAX_SHIFT_USD=$(touch ${commandExecCheckFile})
TZ="Asia/Kolkata"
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
    assert.equal(readVal('MAX_SHIFT_USD'), `$(touch ${commandExecCheckFile})`);
    assert.equal(readVal('TZ'), 'Asia/Kolkata');
    assert.equal(readVal('DISALLOWED_KEY'), '');
    assert.equal(readVal('SECRET_TOKEN'), '');

    assert.equal(existsSync(commandExecCheckFile), false);

    const stderrStr = res.stderr ? res.stderr.toString() : '';
    assert.match(stderrStr, /Ignored key 'DISALLOWED_KEY'/);
    assert.match(stderrStr, /Ignored key 'SECRET_TOKEN'/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
