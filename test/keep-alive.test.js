import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { chmodSync, existsSync } from 'node:fs';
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
