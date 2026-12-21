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

test('dashboard preserves null elapsed time and renders recorded mutation facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gs-dashboard-facts-'));
  const shiftId = 'facts-shift';
  await mkdir(join(root, 'runs', shiftId, 'fix-01'), { recursive: true });
  await writeFile(join(root, 'runs', shiftId, 'report-facts.json'), JSON.stringify({ facts: {
    wallClockHours: null, counts: { tried: 1, proven: 0, refused: 0, crewErrorFixes: 1 },
    targets: [{ name: 'target', tried: 1, proven: 0, refused: 0, crewErrors: 1 }],
    fixes: [{ runId: 'fix-01', target: 'target', outcome: 'crew_error', reason: 'failed' }],
  } }));
  await writeFile(join(root, 'runs', shiftId, 'fix-01', 'state.json'), JSON.stringify({ steps: {
    prover_prove: { evidence: { mutation: { score: 0.875, testKills: 2, timeouts: 1, changedLine: { killed: 2, total: 2 } } } },
  } }));
  const html = generateDashboard({ root, shiftId });
  assert.match(html, /not recorded/);
  assert.doesNotMatch(html, /0\.875/);
  assert.match(html, /direct score<\/dt><dd>2\/2<\/dd>/);
  assert.match(html, />2<\/dd>/);
  assert.match(html, />1<\/dd>/);
  assert.match(html, /1 execution failure</);
  assert.doesNotMatch(html, /1 execution failures/);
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
