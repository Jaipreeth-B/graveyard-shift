import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { behavioralCounterexample, changedLineRangesFromPatch, morningReviewWindows, mutationIdentity, recurringMutationGroups, syntheticMutationChallenge, syntheticReportChallenge, syntheticReportTamperChecks, validateReceipt, verifyReceiptOnDisk } from '../src/offline/evidence.js';
import { buildSchedulerPlan } from '../src/crew/memory.js';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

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

test('scheduler defers repeated same-policy weakness but invalidates on a new source revision', () => {
  const records = [{ metadata: { file: 'src/cpal.mjs', kind: 'weak-tests', sourceRevision: 'abc', policyKey: JSON.stringify({ allowedRules: ['S7773'] }) } }, { metadata: { file: 'src/cpal.mjs', kind: 'weak-tests', sourceRevision: 'abc', policyKey: JSON.stringify({ allowedRules: ['S7773'] }) } }];
  const candidates = [{ key: 'a', file: 'src/cpal.mjs', line: 10 }, { key: 'b', file: 'src/other.mjs', line: 2 }];
  const plan = buildSchedulerPlan(candidates, records, { sourceRevision: 'abc', policy: { allowedRules: ['S7773'] } });
  assert.equal(plan.decisions[0].decision, 'defer-for-test-investigation');
  assert.equal(plan.ordered[0].key, 'b');
  const fresh = buildSchedulerPlan([{ ...candidates[0], sourceRevision: 'def' }], records, { sourceRevision: 'def', policy: { allowedRules: ['S7773'] } });
  assert.equal(fresh.decisions[0].decision, 'eligible');
});

test('on-disk verifier reports missing raw evidence as unknown and detects swapped commit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-receipt-verifier-'));
  const receipt = join(dir, 'receipt.json');
  writeFileSync(receipt, JSON.stringify({ schemaVersion: 2, kind: 'offline-qualification-receipt', generatedAt: '2026-01-01T00:00:00.000Z', command: 'test', evidence: {}, policy: {}, provenance: { commit: 'wrong' }, rawPointers: ['missing.json'], historicalLimitations: [] }));
  const result = verifyReceiptOnDisk({ receiptPath: receipt, trustedRoots: [dir] });
  assert.equal(result.status, 'unknown');
  assert.ok(result.unknown.some((item) => item.includes('raw evidence missing')));
  writeFileSync(join(dir, 'raw.json'), JSON.stringify({ receipts: [{ key: 'x', text: 'same' }, { key: 'x', text: 'same' }] }));
  const duplicate = { schemaVersion: 2, kind: 'offline-qualification-receipt', generatedAt: '2026-01-01T00:00:00.000Z', command: 'test', evidence: {}, policy: {}, provenance: {}, rawPointers: ['raw.json'], historicalLimitations: [] };
  writeFileSync(receipt, JSON.stringify(duplicate));
  const corrupted = verifyReceiptOnDisk({ receiptPath: receipt, trustedRoots: [dir] });
  assert.equal(corrupted.status, 'unverified');
  assert.ok(corrupted.errors.some((item) => item.includes('duplicate receipts')));
});

test('CLI receipt states are independently verified, unknown for absent raw evidence, and reject traversal, symlink, and swapped scan', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-receipt-audit-'));
  const facts = { counts: { tried: 1, proven: 1, refused: 0, crewErrors: 0 }, fixes: [] };
  const metrics = { shiftId: null, tried: 1, proven: 1, refused: 0, crewErrors: 0, wallClockSeconds: null, restarts: null, plannedKills: null, unplannedCrashes: null, coverage: 'saved facts only; no inferred coverage', definitions: { tried: 'saved issue-bearing ledger entries', proven: 'saved entries with outcome proven', refused: 'saved entries with outcome refused', crewErrors: 'saved crew error entries', wallClockSeconds: 'clock-out minus first saved shift event' } };
  writeFileSync(join(dir, 'facts.json'), JSON.stringify(facts));
  writeFileSync(join(dir, 'raw.json'), JSON.stringify({ metrics, scan: 'scan-1' }));
  const receipt = (pointer, scan = 'scan-1') => ({ schemaVersion: 2, kind: 'offline-qualification-receipt', generatedAt: '2026-01-01T00:00:00.000Z', command: 'test', evidence: { metrics }, policy: {}, provenance: { factsPath: join(dir, 'facts.json'), scan }, rawPointers: [pointer], historicalLimitations: [] });
  const validPath = join(dir, 'valid.json'); writeFileSync(validPath, JSON.stringify(receipt('raw.json')));
  assert.equal(verifyReceiptOnDisk({ receiptPath: validPath, trustedRoots: [dir] }).status, 'verified');
  const absentPath = join(dir, 'absent.json'); writeFileSync(absentPath, JSON.stringify(receipt('absent-raw.json')));
  assert.equal(verifyReceiptOnDisk({ receiptPath: absentPath, trustedRoots: [dir] }).status, 'unknown');
  const traversalPath = join(dir, 'traversal.json'); writeFileSync(traversalPath, JSON.stringify(receipt('../outside.json')));
  assert.equal(verifyReceiptOnDisk({ receiptPath: traversalPath, trustedRoots: [dir] }).status, 'unverified');
  const outside = join(tmpdir(), `gs-outside-${Date.now()}.json`); writeFileSync(outside, JSON.stringify({ metrics }));
  symlinkSync(outside, join(dir, 'escape.json'));
  const symlinkPath = join(dir, 'symlink.json'); writeFileSync(symlinkPath, JSON.stringify(receipt('escape.json')));
  assert.equal(verifyReceiptOnDisk({ receiptPath: symlinkPath, trustedRoots: [dir] }).status, 'unverified');
  const swappedPath = join(dir, 'swapped.json'); writeFileSync(swappedPath, JSON.stringify(receipt('raw.json', 'scan-2')));
  assert.equal(verifyReceiptOnDisk({ receiptPath: swappedPath, trustedRoots: [dir] }).status, 'unverified');
});

test('actual run-shaped evidence is verified from state, JSONL, receipt, and an external manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-actual-run-verifier-'));
  const state = {
    runId: 'fix-01',
    steps: {
      scout_pick: { target: 'demo', issue: { key: 'issue-1', rule: 'S7773', file: 'src/a.js', line: 4 } },
      surgeon_fix: { ok: true, baseCommit: 'base-1', commit: 'fix-1' },
      prover_prove: { proven: true, evidence: { tests: { passing: 2 }, mutation: { killed: 1, total: 1, score: 1 }, sonar: { pullRequestScan: { analysisId: 'analysis-1' }, gate: 'OK' } } },
      prover_land: { outcome: 'proven', landed: true, stagingCommit: 'fix-1' },
    },
  };
  const metrics = { tried: 1, proven: 1, refused: 0, crewErrors: 0, restarts: 1, plannedKills: 1, unplannedCrashes: 0 };
  const fixDir = join(dir, 'fix-01');
  mkdirSync(fixDir);
  writeFileSync(join(fixDir, 'state.json'), JSON.stringify(state));
  writeFileSync(join(fixDir, 'log.jsonl'), '{"event":"land.landed"}\n');
  writeFileSync(join(dir, 'shift-log.jsonl'), [
    // One planned kill as the crew really logs it, plus a handled crew error: neither is an unplanned crash.
    { event: 'drill.kill' }, { event: 'supervisor.restart', signal: 'SIGKILL' }, { event: 'shift.stale_lock' }, { event: 'shift.resumed' }, { event: 'shift.crew_error' },
  ].map((e) => `${JSON.stringify(e)}\n`).join(''));
  writeFileSync(join(dir, 'sonar.json'), JSON.stringify({ receipts: [{ key: 'issue-1', text: 'Graveyard Shift receipt: commit fix-1' }] }));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ runs: [{ runId: 'fix-01', target: 'demo', issue: 'issue-1', baseCommit: 'base-1', commit: 'fix-1', stagingCommit: 'fix-1', analysis: 'analysis-1' }] }));
  const receipt = { schemaVersion: 2, kind: 'offline-qualification-receipt', generatedAt: '2026-01-01T00:00:00.000Z', command: 'actual fixture', evidence: { metrics }, policy: {}, provenance: { manifestPath: join(dir, 'manifest.json') }, rawPointers: ['fix-01/state.json', 'fix-01/log.jsonl', 'shift-log.jsonl', 'sonar.json'], historicalLimitations: [] };
  const receiptPath = join(dir, 'receipt.json');
  writeFileSync(receiptPath, JSON.stringify(receipt));
  const verified = verifyReceiptOnDisk({ receiptPath, trustedRoots: [dir] });
  assert.equal(verified.status, 'verified', JSON.stringify(verified));
  const cli = execFileSync(process.execPath, ['bin/offline-evidence.js', '--verify', receiptPath, '--trusted-root', dir], { cwd: process.cwd(), encoding: 'utf8' });
  assert.equal(JSON.parse(cli).status, 'verified');
  state.steps.prover_land.stagingCommit = 'tampered';
  writeFileSync(join(fixDir, 'state.json'), JSON.stringify(state));
  assert.equal(verifyReceiptOnDisk({ receiptPath, trustedRoots: [dir] }).status, 'unverified');
});

test('synthetic mutation challenge reports a behavioral kill', () => {
  const challenge = syntheticMutationChallenge({ original: (n) => n * 2, mutant: (n) => n + 2, cases: [1, 3] });
  assert.equal(challenge.status, 'counterexample-found');
  assert.equal(challenge.differences.length, 2);
});
