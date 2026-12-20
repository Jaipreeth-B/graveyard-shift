import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeChangedLineMutants } from '../src/crew/prover.js';

const mutant = (status, line) => ({ status, location: { start: { line } }, mutatorName: 'BinaryOperator' });
const report = (entries) => ({ files: Object.fromEntries(entries) });

test('direct mutation evidence matches normalized target path and exact added hunks', () => {
  const fix = { file: 'src/lib/isInt.js', changedRanges: [[2, 2], [10, 10]], changedRange: [2, 10] };
  const result = summarizeChangedLineMutants(report([
    ['./src\\lib\\isInt.js', { mutants: [mutant('Killed', 2), mutant('Killed', 5), mutant('Killed', 10)] }],
    ['src/other.js', { mutants: [mutant('Killed', 2)] }],
  ]), fix);
  assert.deepEqual(result, { killed: 2, survived: 0, noCoverage: 0, total: 2 });
  assert.deepEqual(result.directByHunk, [
    { killed: 1, survived: 0, noCoverage: 0, total: 1 },
    { killed: 1, survived: 0, noCoverage: 0, total: 1 },
  ]);
});

test('direct mutation evidence records zero and missing-hunk evidence', () => {
  const zero = summarizeChangedLineMutants({ files: {} }, { file: 'src/a.js', changedRanges: [], changedRange: null });
  assert.deepEqual(zero, { killed: 0, survived: 0, noCoverage: 0, total: 0 });
  assert.deepEqual(zero.directByHunk, []);
  const missing = summarizeChangedLineMutants(report([
    ['src/a.js', { mutants: [mutant('Killed', 2)] }],
  ]), { file: 'src/a.js', changedRanges: [[2, 2], [20, 20]], changedRange: [2, 20] });
  assert.deepEqual(missing.directByHunk, [
    { killed: 1, survived: 0, noCoverage: 0, total: 1 },
    { killed: 0, survived: 0, noCoverage: 0, total: 0 },
  ]);
});
