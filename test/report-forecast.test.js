import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectFacts } from '../src/report/facts.js';
import { factCheck } from '../src/report/fact-check.js';
import { refusalWhy, renderReport } from '../src/report/render.js';

const config = { targets: [{ name: 'a', repo: 'org/a' }, { name: 'b', repo: 'org/b' }] };
const issue = (key, file, line) => ({ key, rule: 'js:S1', file, line });
const forecastIssue = (verdict, file, line, reason = verdict) => ({
  verdict, rule: 'js:S1', file, line, range: [line, line],
  changedLine: { killed: verdict === 'impossible' ? 0 : 1, total: verdict === 'impossible' ? 0 : 1 },
  function: { killed: 1, total: 1 }, reason,
});

async function fixture({ forecast = true, memory = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'gs-report-forecast-'));
  const states = {
    'fix-01': { runId: 'fix-01', target: 'a', steps: {
      scout_pick: { target: 'a', issue: issue('p', 'src/a.js', 10), ...(memory ? { recalledMemories: 1, memoryPicks: 1 } : {}) },
      surgeon_fix: { ok: true, commit: 'abc123', file: 'src/a.js', linesChanged: 1 },
      prover_prove: { evidence: { tests: { passing: 1 }, mutation: { killed: 1, total: 1, score: 1 }, sonar: { issueGone: true, newIssueCount: 0, gate: 'OK' } } },
      prover_land: { landed: true, outcome: 'proven', stagingCommit: 'abc123', stagingConfirm: { beforeCount: 1, issueClosed: true } },
    } },
    'fix-02': { runId: 'fix-02', target: 'a', steps: { scout_pick: { target: 'a', issue: issue('w', 'src/a.js', 20) }, prover_land: { outcome: 'refused', failedAt: 'mutation' } } },
    'fix-03': { runId: 'fix-03', target: 'b', steps: { scout_pick: { target: 'b', issue: issue('u', 'src/b.js', 30) } } },
    'fix-04': { runId: 'fix-04', target: 'a', steps: { scout_pick: { target: 'a', issue: issue('r', 'src/a.js', 22) }, prover_land: { outcome: 'refused', failedAt: 'mutation' } } },
  };
  const fixes = [
    { runId: 'fix-01', target: 'a', issueKey: 'p', outcome: 'proven' },
    { runId: 'fix-02', target: 'a', issueKey: 'w', outcome: 'refused', reason: 'mutation score 0.50 below 0.8 (1/2 killed)', failedAt: 'mutation' },
    { runId: 'fix-03', target: 'b', issueKey: 'u', outcome: 'crew_error', crewError: true },
    { runId: 'fix-04', target: 'a', issueKey: 'r', outcome: 'refused', reason: 'no direct mutants on the edited hunks', failedAt: 'mutation' },
  ];
  await writeFile(join(dir, 'shift.json'), JSON.stringify({ shiftId: 's1', fixes }));
  for (const [name, state] of Object.entries(states)) {
    await mkdir(join(dir, name));
    await writeFile(join(dir, name, 'state.json'), JSON.stringify(state));
    if (memory && name === 'fix-01') await writeFile(join(dir, name, 'log.jsonl'), JSON.stringify({ event: 'memory.written', kind: 'proven', file: 'src/a.js', target: 'a', message: 'saved' }));
  }
  if (forecast) await writeFile(join(dir, 'forecast.json'), JSON.stringify({
    version: 1, measuredAt: '2026-12-22T12:12:34+05:30', minMutationScore: 0.8,
    targets: {
      a: { sourceRevision: 'aaa', issues: { p: forecastIssue('provable', 'src/a.js', 10), r: forecastIssue('provable', 'src/a.js', 22), w: forecastIssue('weak', 'src/a.js', 20), i: forecastIssue('impossible', 'src/a.js', 25, 'no direct mutants') } },
      b: { sourceRevision: 'bbb', issues: { q: forecastIssue('provable', 'src/b.js', 40) } },
    },
  }));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

async function reportOf(dir, cfg = config) {
  return renderReport(await collectFacts(dir, { config: cfg }));
}

test('the forecast section counts provable, weak, impossible, unknown, proven and refused from saved files', async () => {
  const f = await fixture();
  try {
    const md = await reportOf(f.dir);
    assert.match(md, /3 provable, 1 weak, 1 impossible/);
    assert.match(md, /The crew tried 2 issues the forecast called provable: 1 proven, 1 refused, 0 not finished\./);
    assert.match(md, /The crew tried 1 issues the forecast called weak: 0 proven, 1 refused, 0 not finished\./);
    assert.match(md, /1 tried issue had no forecast\./);
    assert.match(md, /Measured at 2026-12-22 12:12:34 \(IST\): 5 issues in the queue; 3 provable, 1 weak, 1 impossible\./);
    assert.match(md, /Issues refused on earlier nights are not counted\./);
    assert.match(md, /\| a \| 2 \| 1 \| 1 \| 3 \| 1 \|/);
    assert.match(md, /\| b \| 1 \| 0 \| 0 \| 1 \| 0 \|/);
  } finally { await f.cleanup(); }
});

test('the forecast section comes after the whole per-target block', async () => {
  const f = await fixture();
  try {
    const md = await reportOf(f.dir);
    assert.ok(md.indexOf('Crew memory:') < md.indexOf('## Forecast against result'));
    assert.ok(md.indexOf('Scout:') < md.indexOf('## Forecast against result'));
    assert.ok(md.indexOf('## Forecast against result') < md.indexOf('## What needs you'));
  } finally { await f.cleanup(); }
});

test('a provable issue that was refused is listed with its reason', async () => {
  const f = await fixture();
  try {
    const md = await reportOf(f.dir);
    assert.ok(md.includes('Provable issues refused:') && md.includes('src/a.js:22'));
  } finally { await f.cleanup(); }
});

test('a changed number in the forecast section fails the fact check', async () => {
  const f = await fixture();
  try {
    const md = await reportOf(f.dir);
    const pass = await factCheck(md, f.dir, { config });
    assert.equal(pass.passed, true);
    for (const edited of [
      md.replace('5 issues in the queue', '9 issues in the queue'),
      md.replace('| a | 2 | 1 | 1 | 3 | 1 |', '| a | 9 | 1 | 1 | 2 | 1 |'),
      md.replace('"provable":3', '"provable":9'),
    ]) assert.equal((await factCheck(edited, f.dir, { config })).passed, false);
  } finally { await f.cleanup(); }
});

test('no, broken or version 2 forecast gives the same report as before', async () => {
  for (const kind of ['none', 'broken', 'v2']) {
    const f = await fixture({ forecast: false });
    try {
      const before = await reportOf(f.dir);
      if (kind !== 'none') await writeFile(join(f.dir, 'forecast.json'), kind === 'broken' ? '{' : JSON.stringify({ version: 2 }));
      assert.equal(await reportOf(f.dir), before);
    } finally { await f.cleanup(); }
  }
});

test('a line where no fake bug can be planted says so', () => {
  assert.equal(refusalWhy({ failedAt: 'mutation', reason: 'no direct mutants on the edited hunks', mutation: { killed: 6, total: 6 } }), 'no fake bug can be planted on the changed line, so nothing shows that the tests watch it');
});

test('a surviving fake bug on the changed line says so', () => {
  assert.equal(refusalWhy({ failedAt: 'mutation', mutation: { killed: 5, total: 6, score: 0.833 } }), 'the tests missed 1 of 6 fake bugs on the changed line itself');
});

test('a low score keeps the old wording with its numbers', () => {
  assert.equal(refusalWhy({ failedAt: 'mutation', mutation: { killed: 2, total: 6, score: 0.333 } }), "the tests missed 4 of 6 fake bugs, so the crew didn't trust them");
});

test('one memory and one waiting fix use the singular, and the old wording still passes the check', async () => {
  const f = await fixture({ forecast: false, memory: true });
  try {
    const md = await reportOf(f.dir);
    assert.match(md, /recalled 1 memory .* wrote 1 new memory/);
    const old = md.replace('recalled 1 memory', 'recalled 1 memories').replace('wrote 1 new memory', 'wrote 1 new memories');
    assert.equal((await factCheck(old, f.dir, { config })).passed, true);
  } finally { await f.cleanup(); }
});

test('a report with a wrong unplanned crash count, staging confirmation or Scout line still fails', async () => {
  const f = await fixture();
  try {
    const md = await reportOf(f.dir);
    for (const edited of [md.replace('0 unplanned crashes', '9 unplanned crashes'), md.replace('Staging confirmed |', 'Staging confirmed |\n| bad |'), md.replace('Scout:', 'Scout: wrong')]) {
      assert.equal((await factCheck(edited, f.dir, { config })).passed, false);
    }
  } finally { await f.cleanup(); }
});
