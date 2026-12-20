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
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'NODE_TEST_CONTEXT'));
    await exec(process.execPath, [file], { cwd, env, maxBuffer: 1024 * 1024 });
    return { passed: true, output: '' };
  } catch (error) {
    return { passed: false, output: `${error.stdout ?? ''}${error.stderr ?? ''}`, errorCode: error.code ?? null };
  }
}

function isIntendedFaultFailure(result, expected, actual) {
  return result.passed === false &&
    /AssertionError/.test(result.output) &&
    new RegExp(`expected: ${expected}`).test(result.output) &&
    new RegExp(`actual: ${actual}`).test(result.output) &&
    !/(SyntaxError|ERR_MODULE_NOT_FOUND|Cannot find module|InfrastructureError)/.test(result.output);
}

test('offline test-writer qualification: baseline, fault rejection, and hidden bad-behavior check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs-test-writer-qualification-'));
  try {
    const source = join(dir, 'score.mjs');
    const candidate = join(dir, 'candidate.test.mjs');
    const hidden = join(dir, 'hidden.test.mjs');
    const badCandidate = join(dir, 'bad-candidate.test.mjs');
    const syntaxError = join(dir, 'syntax-error.test.mjs');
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
    const badCandidateText = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampScore } from './score.mjs';

test('bad candidate accidentally blesses the fault', () => {
  assert.equal(clampScore(150), 150);
});
`;
    await writeFile(source, sourceText);
    await writeFile(candidate, candidateText); // The proposed artifact is this test; the implementation is only a scoped fixture.
    await writeFile(hidden, hiddenText);
    await writeFile(badCandidate, badCandidateText);
    await writeFile(syntaxError, 'import { test } from \'node:test\';\ntest(\'broken\', () => {\n');

    const baselineOne = await runNodeTest(candidate, dir);
    const baselineTwo = await runNodeTest(candidate, dir);
    assert.equal(baselineOne.passed, true, baselineOne.output);
    assert.equal(baselineTwo.passed, true, baselineTwo.output);

    // A separate, behavior-preserving implementation must also pass the proposed test.
    await writeFile(source, 'export function clampScore(value) { if (value < 0) return 0; if (value > 100) return 100; return value; }\n');
    const alternateImplementation = await runNodeTest(candidate, dir);
    assert.equal(alternateImplementation.passed, true, alternateImplementation.output);

    await writeFile(source, 'export function clampScore(value) { return Math.max(0, value); }\n');
    const injectedFault = await runNodeTest(candidate, dir);
    assert.equal(isIntendedFaultFailure(injectedFault, 100, 150), true, `fault was not rejected by an intended AssertionError: ${injectedFault.output}`);

    const badCandidateFault = await runNodeTest(badCandidate, dir);
    assert.equal(badCandidateFault.passed, true, 'bad candidate did not demonstrate that it blesses the fault');

    const hiddenFault = await runNodeTest(hidden, dir);
    assert.equal(isIntendedFaultFailure(hiddenFault, 100, 150), true, `hidden test did not independently reject the fault: ${hiddenFault.output}`);

    const syntaxFailure = await runNodeTest(syntaxError, dir);
    assert.equal(isIntendedFaultFailure(syntaxFailure, 100, 150), false, 'syntax errors must not qualify as fault failures');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
