import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

async function runNodeTest(file, cwd) {
  try {
    await exec(process.execPath, [file], { cwd });
    return { passed: true };
  } catch (error) {
    return { passed: false, output: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

test('offline test-writer qualification: baseline, fault rejection, and hidden bad-behavior check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs-test-writer-qualification-'));
  try {
    const source = join(dir, 'score.mjs');
    const candidate = join(dir, 'candidate.test.mjs');
    const hidden = join(dir, 'hidden.test.mjs');
    const sourceText = 'export function clampScore(value) { return Math.max(0, Math.min(100, value)); }\n';
    // This candidate is authored in this repository for a deterministic offline demo; no model generated it.
    const candidateText = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampScore } from './score.mjs';

test('clamps values at both boundaries and preserves an interior score', () => {
  assert.equal(clampScore(-5), 0);
  assert.equal(clampScore(42), 42);
  assert.equal(clampScore(150), 100);
});
`;
    const hiddenText = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampScore } from './score.mjs';

test('hidden bad-behavior check rejects an out-of-range result', () => {
  assert.equal(clampScore(150), 100);
});
`;
    await writeFile(source, sourceText);
    await writeFile(candidate, candidateText);
    await writeFile(hidden, hiddenText);

    const baselineOne = await runNodeTest(candidate, dir);
    const baselineTwo = await runNodeTest(candidate, dir);
    assert.equal(baselineOne.passed, true, baselineOne.output);
    assert.equal(baselineTwo.passed, true, baselineTwo.output);

    await writeFile(source, 'export function clampScore(value) { return value; }\n');
    const injectedFault = await runNodeTest(candidate, dir);
    assert.equal(injectedFault.passed, false, 'candidate blessed the injected benign fault');

    const hiddenFault = await runNodeTest(hidden, dir);
    assert.equal(hiddenFault.passed, false, 'hidden bad-behavior test blessed the bad result');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

