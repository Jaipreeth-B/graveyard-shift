import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectFacts } from '../src/report/facts.js';
import { renderReport } from '../src/report/render.js';
import { factCheck, savedNumbers } from '../src/report/fact-check.js';
import { openHandoverPr } from '../src/report/handover.js';
import { mergeTraces, runTeamworkCheck } from '../src/report/teamwork.js';
import { parseReportArgs } from '../bin/report.js';

test('parseReportArgs parses --shift-id and --no-pr', () => {
  assert.deepEqual(parseReportArgs(['--shift-id', 'S1', '--no-pr']), { shiftId: 'S1', openPr: false });
  assert.deepEqual(parseReportArgs(['--shift-id=S2']), { shiftId: 'S2', openPr: true });
  assert.deepEqual(parseReportArgs(['S3']), { shiftId: 'S3', openPr: true });
  assert.throws(() => parseReportArgs([]), /Usage:/);
});

test('collectFacts on fixture copy of runs/2026-12-18T0909-shift', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-'));
  try {
    const shiftDir = join(tmp, 'shift');
    cpSync('runs/2026-12-18T0909-shift', shiftDir, { recursive: true });
    const facts = await collectFacts(shiftDir);
    assert.equal(facts.shiftId, '2026-12-18T0909-shift');
    assert.deepEqual(facts.counts, {
      tried: 3,
      proven: 2,
      refused: 1,
      crewErrorFixes: 0,
      crewErrors: 0,
      restarts: 1,
      plannedKills: 1,
      unplannedCrashes: 0,
      restartTirionRepeated: 0,
      crewErrorRetries: 0,
      sweeps: 1,
    });
    assert.equal(facts.fixes.length, 3);
    assert.equal(facts.fixes[0].outcome, 'refused');
    assert.equal(facts.fixes[1].outcome, 'proven');
    assert.equal(facts.fixes[2].outcome, 'proven');
    assert.ok(facts.incidents.some((i) => i.event === 'drill.kill'));
    assert.ok(facts.incidents.some((i) => i.event === 'supervisor.restart'));
    assert.ok(facts.incidents.some((i) => i.event === 'supervisor.sweep'));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('renderReport contains all sections and facts block', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-'));
  try {
    const shiftDir = join(tmp, 'shift');
    cpSync('runs/2026-12-18T0909-shift', shiftDir, { recursive: true });
    const facts = await collectFacts(shiftDir);
    const md = renderReport(facts);
    assert.match(md, /^# Graveyard Shift: night of 2026-12-18 \(IST\)/m);
    assert.match(md, /^## Summary/m);
    assert.match(md, /^## What needs you/m);
    assert.match(md, /^## Receipts/m);
    assert.match(md, /^## Refusals/m);
    assert.match(md, /^## Unsure/m);
    assert.match(md, /^## Fire drill/m);
    assert.match(md, /^## Incident timeline/m);
    assert.match(md, /^## Fixing vs proving/m);
    assert.match(md, /^## Rule scoreboard/m);
    assert.match(md, /^## Checks/m);
    assert.match(md, /^## Cost/m);
    assert.match(md, /<!-- graveyard-shift-facts \{.*\} -->/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('factCheck PASS on honest report and FAIL when summary or facts block is edited', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-'));
  try {
    const shiftDir = join(tmp, 'shift');
    cpSync('runs/2026-12-18T0909-shift', shiftDir, { recursive: true });
    const facts = await collectFacts(shiftDir);
    const md = renderReport(facts);

    const pass = await factCheck(md, shiftDir);
    assert.equal(pass.passed, true);
    assert.ok(pass.checked > 0);
    assert.equal(pass.mismatches.length, 0);

    const editedSummary = md.replace('2 proven', '3 proven');
    const failSummary = await factCheck(editedSummary, shiftDir);
    assert.equal(failSummary.passed, false);
    assert.ok(failSummary.mismatches.some((m) => m.fact.includes('proven')));

    const editedBlock = md.replace('"proven":2', '"proven":3');
    const failBlock = await factCheck(editedBlock, shiftDir);
    assert.equal(failBlock.passed, false);
    assert.ok(failBlock.mismatches.some((m) => m.fact.includes('proven')));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('scoreboard flags an unlabelled SIGKILL restart as broken', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(shiftDir, { recursive: true });
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({ shiftId: 's1', startedAt: '2026-12-18T01:00:00.000+05:30', fixes: [] }));
    writeFileSync(join(shiftDir, 'log.jsonl'), [
      JSON.stringify({ at: '2026-12-18T01:00:00.000+05:30', role: 'shift', event: 'shift.started', message: 'start' }),
      JSON.stringify({ at: '2026-12-18T01:01:00.000+05:30', role: 'supervisor', event: 'supervisor.restart', signal: 'SIGKILL', code: null }),
    ].join('\n'));
    const facts = await collectFacts(shiftDir);
    const rule = facts.rules.find((r) => r.rule === 'Planned kills labelled');
    assert.ok(rule);
    assert.equal(rule.checked, 1);
    assert.equal(rule.broken, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('savedNumbers classifies crew errors prior to prover_land based on shift.json ledger', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-saved-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    writeFileSync(join(shiftDir, 'fix-01', 'state.json'), JSON.stringify({
      runId: 'fix-01',
      steps: {
        scout_pick: { issue: { key: 'k', rule: 'javascript:S7773', file: 'src/a.js', line: 1 }, target: 'exceljs' },
        surgeon_fix: { ok: true, commit: 'abc1234', file: 'src/a.js' },
      },
    }));
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({
      fixes: [{ n: 1, runId: 'fix-01', outcome: 'crew_error', crewError: true, reason: 'crew error: Prover infrastructure failure' }],
      crewErrors: 1,
    }));
    writeFileSync(join(shiftDir, 'log.jsonl'), JSON.stringify({ at: '2026-12-19T00:00:00.000Z', role: 'crew', event: 'run.failed', message: 'failed' }) + '\n');

    const res1 = savedNumbers(shiftDir);
    assert.equal(res1.tried, 1);
    assert.equal(res1.proven, 0);
    assert.equal(res1.refused, 0);
    assert.equal(res1.crewErrorFixes, 1);

    const shiftDirRefused = join(tmp, 'shift-refused');
    mkdirSync(join(shiftDirRefused, 'fix-01'), { recursive: true });
    writeFileSync(join(shiftDirRefused, 'fix-01', 'state.json'), JSON.stringify({
      runId: 'fix-01',
      steps: {
        scout_pick: { issue: { key: 'k', rule: 'javascript:S7773', file: 'src/a.js', line: 1 }, target: 'exceljs' },
        surgeon_fix: { ok: true, commit: 'abc1234', file: 'src/a.js' },
        prover_land: { outcome: 'refused' },
      },
    }));
    writeFileSync(join(shiftDirRefused, 'shift.json'), JSON.stringify({
      fixes: [{ n: 1, runId: 'fix-01', outcome: 'refused', reason: 'refused' }],
      crewErrors: 0,
    }));
    writeFileSync(join(shiftDirRefused, 'log.jsonl'), '');

    const res2 = savedNumbers(shiftDirRefused);
    assert.equal(res2.tried, 1);
    assert.equal(res2.proven, 0);
    assert.equal(res2.refused, 1);
    assert.equal(res2.crewErrorFixes, 0);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('openHandoverPr creates vs updates vs skips and always passes --repo', async () => {
  const config = {
    ghBin: '/usr/bin/gh',
    targetRepo: 'MohanaKrishna090033/validator.js',
    targetMainBranch: 'master',
    openPr: true,
  };

  // Skip when openPr is false
  const skippedOff = await openHandoverPr({ config: { ...config, openPr: false }, reportPath: '/path/report.md', shiftId: 's1' });
  assert.equal(skippedOff.action, 'skipped');

  // Skip when ahead_by is 0
  const calls0 = [];
  const gh0 = async (bin, args) => {
    calls0.push(args);
    if (args[0] === 'api') return { code: 0, stdout: '0\n', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const skipped0 = await openHandoverPr({ config, reportPath: '/path/report.md', shiftId: 's1', gh: gh0 });
  assert.equal(skipped0.action, 'skipped');
  assert.match(skipped0.reason, /no commits ahead/);

  // Create when ahead_by > 0 and no open PR
  const callsCreate = [];
  const ghCreate = async (bin, args) => {
    callsCreate.push(args);
    if (args[0] === 'api' && args[1].includes('/compare/')) return { code: 0, stdout: '2\n', stderr: '' };
    if (args[0] === 'api' && args[1].includes('/pulls?state=open')) return { code: 0, stdout: '[]\n', stderr: '' };
    if (args[0] === 'pr' && args[1] === 'create') return { code: 0, stdout: 'https://github.com/foo/bar/pull/1\n', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const created = await openHandoverPr({ config, reportPath: '/path/report.md', shiftId: '2026-12-18T0909-shift', gh: ghCreate });
  assert.equal(created.action, 'created');
  assert.equal(created.url, 'https://github.com/foo/bar/pull/1');
  for (const args of callsCreate) {
    if (args[0] === 'pr') {
      assert.ok(args.includes('--repo'), `Expected --repo in ${args.join(' ')}`);
      assert.ok(args.includes('MohanaKrishna090033/validator.js'));
    }
  }

  // Update when open PR exists
  const callsUpdate = [];
  const ghUpdate = async (bin, args) => {
    callsUpdate.push(args);
    if (args[0] === 'api' && args[1].includes('/compare/')) return { code: 0, stdout: '2\n', stderr: '' };
    if (args[0] === 'api' && args[1].includes('/pulls?state=open')) return { code: 0, stdout: JSON.stringify([{ number: 42, html_url: 'https://github.com/foo/bar/pull/42' }]), stderr: '' };
    if (args[0] === 'api' && args[1] === '--method' && args[2] === 'PATCH') return { code: 0, stdout: '', stderr: '' };
    if (args[0] === 'api' && args[1] === '--method' && args[2] === 'POST') return { code: 0, stdout: '', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const updated = await openHandoverPr({ config, reportPath: '/path/report.md', shiftId: '2026-12-18T0909-shift', gh: ghUpdate });
  assert.equal(updated.action, 'updated');
  assert.equal(updated.url, 'https://github.com/foo/bar/pull/42');
  assert.deepEqual(callsUpdate[0], ['api', 'repos/MohanaKrishna090033/validator.js/compare/master...night-shift/staging', '--jq', '.ahead_by']);
  assert.deepEqual(callsUpdate[1], ['api', 'repos/MohanaKrishna090033/validator.js/pulls?state=open&head=MohanaKrishna090033:night-shift/staging&base=master']);
  assert.deepEqual(callsUpdate[2], ['api', '--method', 'PATCH', 'repos/MohanaKrishna090033/validator.js/pulls/42', '-F', 'body=@/path/report.md']);
  assert.deepEqual(callsUpdate[3], ['api', '--method', 'POST', 'repos/MohanaKrishna090033/validator.js/issues/42/comments', '-f', 'body=Night 2026-12-18T0909-shift added']);
});

test('teamwork merge dedupes events and handles missing omega binary without throwing', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-'));
  try {
    const shiftDir = join(tmp, 'shift');
    const fix1 = join(shiftDir, 'fix-01');
    const fix2 = join(shiftDir, 'fix-02');
    mkdirSync(fix1, { recursive: true });
    mkdirSync(fix2, { recursive: true });
    writeFileSync(join(fix1, 'trace.json'), JSON.stringify([{ id: 'e1', v: 1 }, { id: 'e2', v: 2 }]));
    writeFileSync(join(fix2, 'trace.json'), JSON.stringify([{ id: 'e2', v: 2 }, { id: 'e3', v: 3 }]));

    const merged = mergeTraces(shiftDir);
    assert.equal(merged.events, 3);
    const traceEvents = JSON.parse(readFileSync(merged.path, 'utf8'));
    assert.deepEqual(traceEvents.map((e) => e.id), ['e1', 'e2', 'e3']);

    const check = await runTeamworkCheck({ shiftDir, omegaBin: '/nonexistent/omega' });
    assert.equal(check.passed, false);
    assert.match(check.error, /omega binary not found/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
