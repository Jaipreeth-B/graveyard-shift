import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateDashboard } from '../bin/dashboard.js';

test('dashboard is dynamic, escaped, and supports a single target', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gs-dashboard-'));
  const shiftId = 'demo-shift';
  await mkdir(join(root, 'runs', shiftId, 'fix-01'), { recursive: true });
  await writeFile(join(root, 'runs', shiftId, 'report-facts.json'), JSON.stringify({ facts: {
    shiftId, wallClockHours: 1.5, counts: { tried: 1, proven: 0, refused: 1, crewErrorFixes: 0 },
    targets: [{ name: 'only-target', tried: 1, proven: 0, refused: 1 }],
    fixes: [{ runId: 'fix-01', target: 'only-target', outcome: 'refused', reason: '<unsafe>', issue: { file: 'src/x.js' } }],
  } }));
  await writeFile(join(root, 'runs', shiftId, 'fix-01', 'state.json'), JSON.stringify({ steps: { prover_prove: { evidence: { tests: { passing: 3 } } } } }));
  const html = generateDashboard({ root, shiftId });
  assert.match(html, /only-target/);
  assert.match(html, /&lt;unsafe&gt;/);
  assert.match(html, /id="proof-search"/);
  assert.match(html, /tests passing/);
  assert.doesNotMatch(html, /<unsafe>/);
});

test('dashboard reads a custom runsDir and keeps state links relative to the dashboard', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gs-dashboard-custom-'));
  const runsDir = join(root, 'saved-runs');
  const shiftId = 'custom-shift';
  await mkdir(join(runsDir, shiftId, 'fix-01'), { recursive: true });
  await writeFile(join(runsDir, shiftId, 'report-facts.json'), JSON.stringify({ facts: {
    counts: {}, fixes: [{ runId: 'fix-01', target: 'target', outcome: 'refused', issue: { file: 'src/x.js' } }],
  } }));
  await writeFile(join(runsDir, shiftId, 'fix-01', 'state.json'), '{}');
  const html = generateDashboard({ root, runsDir, shiftId });
  assert.match(html, /href="fix-01\/state\.json"/);
});

test('dashboard validates id and missing reports', () => {
  assert.throws(() => generateDashboard({ root: '/tmp', shiftId: '../bad' }), /Invalid run id/);
  assert.throws(() => generateDashboard({ root: '/tmp', shiftId: 'missing' }), /Report facts not found/);
});
