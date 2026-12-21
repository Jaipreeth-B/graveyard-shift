import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { behavioralCounterexample, recurringMutationGroups, syntheticMutationChallenge, syntheticReportChallenge } from '../src/offline/evidence.js';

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

test('synthetic mutation challenge reports a behavioral kill', () => {
  const challenge = syntheticMutationChallenge({ original: (n) => n * 2, mutant: (n) => n + 2, cases: [1, 3] });
  assert.equal(challenge.status, 'counterexample-found');
  assert.equal(challenge.differences.length, 2);
});
