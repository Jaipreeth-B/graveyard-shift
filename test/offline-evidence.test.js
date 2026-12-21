import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { behavioralCounterexample, changedLineRangesFromPatch, morningReviewWindows, mutationIdentity, recurringMutationGroups, syntheticMutationChallenge, syntheticReportChallenge, syntheticReportTamperChecks, validateReceipt } from '../src/offline/evidence.js';

test('mutation identity and git patch mapping preserve raw evidence', () => {
  assert.deepEqual(changedLineRangesFromPatch('@@ -2,3 +4,2 @@\n'), [[4, 5]]);
  const identity = mutationIdentity({ status: 'Timeout', mutatorName: 'ArithmeticOperator', location: { start: { line: 4, column: 2 } }, replacement: 'x - 1' });
  assert.equal(identity.status, 'Timeout');
  assert.equal(identity.operator, 'ArithmeticOperator');
  assert.equal(identity.location.start.line, 4);
  assert.equal(identity.replacement, 'x - 1');
  assert.equal(identity.raw.status, 'Timeout');
});

test('recurring mutation groups expose the shared CPAL refusal pattern without changing saved evidence', () => {
  const groups = recurringMutationGroups([
    { target: 'opentype.js', changedFile: 'src/tables/cpal.mjs', failedAt: 'mutation', reason: 'weak tests', mutation: { killed: 102, total: 135 }, runId: 'fix-28' },
    { target: 'opentype.js', changedFile: 'src/tables/cpal.mjs', failedAt: 'mutation', reason: 'weak tests', mutation: { killed: 102, total: 135 }, runId: 'fix-29' },
    { target: 'opentype.js', changedFile: 'src/tables/cpal.mjs', failedAt: 'mutation', reason: 'weak tests', mutation: { killed: 102, total: 135 }, runId: 'fix-30' },
  ]);
  assert.deepEqual(groups[0].ids, ['fix-28', 'fix-29', 'fix-30']);
  assert.equal(groups[0].count, 3);
});

test('CPAL behavior counterexample catches a changed color conversion, when the local checkout is available', async (t) => {
  const file = join(process.env.HOME ?? '', 'ns-work/opentype.js/src/tables/cpal.mjs');
  if (!existsSync(file)) { t.skip('local OpenType checkout is unavailable'); return; }
  const { parseColor, formatColor } = await import(`file://${file}`);
  const expected = formatColor(0x12345678, 'hexa');
  const result = behavioralCounterexample(
    () => expected,
    () => '#00000000',
    [0x12345678],
  );
  assert.equal(result.equivalent, false);
  assert.equal(result.differences[0].before, '#56341278');
  assert.equal(parseColor(0x12345678, 'cpal'), 0x12345678);
});

test('synthetic report challenge checks an independently inspectable mutation receipt', () => {
  const challenge = syntheticReportChallenge({ files: { 'src/cpal.mjs': { mutants: [{ status: 'Killed' }, { status: 'Survived' }] } } }, { killed: 1, survived: 1, noCoverage: 0 });
  assert.equal(challenge.pass, true);
  assert.deepEqual(challenge.actual, { killed: 1, survived: 1, noCoverage: 0 });
});

test('six tamper cases and review windows are independently inspectable', () => {
  const tamper = syntheticReportTamperChecks({ counts: { tried: 1, proven: 0, refused: 1, unplannedCrashes: 0 }, target: 'opentype.js', commit: 'abc123', scan: 'analysis-1' });
  assert.deepEqual(tamper.map((item) => item.name), ['count', 'crash', 'commit', 'scan', 'target', 'duplicate']);
  assert.ok(tamper.every((item) => item.detected && item.independent));
  assert.deepEqual(Object.keys(morningReviewWindows([])), ['1m', '5m', '15m']);
  assert.equal(validateReceipt({ schemaVersion: 2, kind: 'offline-qualification-receipt', generatedAt: '2026-01-01T00:00:00.000Z', command: 'x', evidence: {}, policy: {}, provenance: {}, rawPointers: [], historicalLimitations: [] }).valid, true);
});

test('synthetic mutation challenge reports a behavioral kill', () => {
  const challenge = syntheticMutationChallenge({ original: (n) => n * 2, mutant: (n) => n + 2, cases: [1, 3] });
  assert.equal(challenge.status, 'counterexample-found');
  assert.equal(challenge.differences.length, 2);
});
