import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A real kill -9 against the real Omega runtime: test/fixtures/kill-workflow.js runs a 2-step workflow in a child
// process; step two SIGKILLs its own process on its first run. The resume runs in a second child process.
const FIXTURE = fileURLToPath(new URL('./fixtures/kill-workflow.js', import.meta.url));

function runFixture(dir, step2, phase) {
  const env = { ...process.env };
  delete env.OMEGA_TOOL_JOURNAL_DIR;
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, [FIXTURE, dir, step2, phase], { encoding: 'utf8', env });
}

const effects = async (dir) => (await readFile(join(dir, 'effects.log'), 'utf8')).split('\n').filter(Boolean);
const lastJson = (stdout) => JSON.parse(stdout.trim().split('\n').at(-1));

test('kill -9 inside a non-idempotent step: the resume never repeats it, and the refusal is detected', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs-kill-'));
  try {
    const first = runFixture(dir, 'once', 'run');
    assert.equal(first.signal, 'SIGKILL', first.stderr);
    assert.deepEqual(await effects(dir), ['step_one', 'step_two']);

    const second = runFixture(dir, 'once', 'resume');
    assert.equal(second.status, 0, second.stderr);
    const out = lastJson(second.stdout);
    assert.equal(out.status, 'failed');
    assert.equal(out.indeterminateRefusal, true);
    assert.match(out.error, /its external effect is indeterminate, so Omega will not execute it again\.$/);
    // Step one ran exactly once; step two was not executed again.
    assert.deepEqual(await effects(dir), ['step_one', 'step_two']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('kill -9 inside an idempotent step: the resume re-runs it cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs-kill-'));
  try {
    const first = runFixture(dir, 'idempotent', 'run');
    assert.equal(first.signal, 'SIGKILL', first.stderr);

    const second = runFixture(dir, 'idempotent', 'resume');
    assert.equal(second.status, 0, second.stderr);
    const out = lastJson(second.stdout);
    assert.equal(out.status, 'succeeded');
    assert.equal(out.indeterminateRefusal, false);
    assert.deepEqual(await effects(dir), ['step_one', 'step_two', 'step_two']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
