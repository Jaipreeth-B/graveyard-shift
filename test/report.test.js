import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectFacts } from '../src/report/facts.js';
import { renderReport, renderTargetReport, truncateReportBody } from '../src/report/render.js';
import { factCheck, savedNumbers } from '../src/report/fact-check.js';
import { openHandoverPr } from '../src/report/handover.js';
import { mergeTraces, runTeamworkCheck } from '../src/report/teamwork.js';
import { parseReportArgs } from '../bin/report.js';

test('parseReportArgs parses --shift-id, --no-pr, and --no-chronicler', () => {
  assert.deepEqual(parseReportArgs(['--shift-id', 'S1', '--no-pr', '--no-chronicler']), { shiftId: 'S1', openPr: false, chronicler: false });
  assert.deepEqual(parseReportArgs(['--shift-id=S2', '--chronicler']), { shiftId: 'S2', openPr: true, chronicler: true });
  assert.deepEqual(parseReportArgs(['S3']), { shiftId: 'S3', openPr: true, chronicler: undefined });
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

test('renderReport contains all sections, chronicler story under title, and facts block', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-'));
  try {
    const shiftDir = join(tmp, 'shift');
    cpSync('runs/2026-12-18T0909-shift', shiftDir, { recursive: true });
    const facts = await collectFacts(shiftDir);
    facts.chronicler = { story: 'Good morning developer! 2 fixes were proven.', rejected: false };
    const md = renderReport(facts);
    assert.match(md, /^# Graveyard Shift: night of 2026-12-18 \(IST\)/m);
    assert.match(md, /^## The night in a minute/m);
    assert.match(md, /^\*written by the Chronicler \(Tirion\), every number checked against saved state\*/m);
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

    const titleIdx = md.indexOf('# Graveyard Shift: night of 2026-12-18 (IST)');
    const chroniclerIdx = md.indexOf('## The night in a minute');
    const summaryIdx = md.indexOf('## Summary');
    assert.ok(titleIdx < chroniclerIdx && chroniclerIdx < summaryIdx, 'Chronicler section must be right under title and before Summary');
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

test('a fix Tirion redid after a restart is counted once, and report and fact-check agree', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-redo-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    const lines = (events) => events.map((e) => `${JSON.stringify({ at: '2026-12-23T01:00:00.000+05:30', ...e })}\n`).join('');
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({ shiftId: 's1', tirionCalls: 2, spendUsd: 0, fixes: [{ runId: 'fix-01', issueKey: 'k1', outcome: 'refused', failedAt: 'tests' }] }));
    writeFileSync(join(shiftDir, 'log.jsonl'), lines([
      { event: 'supervisor.restart', signal: null, code: 1 }, { event: 'shift.stale_lock' }, { event: 'shift.resumed', fix: 'fix-01' },
    ]));
    writeFileSync(join(shiftDir, 'fix-01', 'state.json'), JSON.stringify({ runId: 'fix-01', steps: {
      scout_pick: { issue: { key: 'k1', rule: 'S1', file: 'src/a.js', line: 1 } },
      surgeon_fix: { ok: true }, prover_land: { outcome: 'refused', failedAt: 'tests' },
    } }));
    writeFileSync(join(shiftDir, 'fix-01', 'log.jsonl'), lines([{ event: 'surgeon.started' }, { event: 'surgeon.started' }]));
    const facts = await collectFacts(shiftDir);
    assert.equal(facts.counts.restartTirionRepeated, 1);
    assert.equal(facts.counts.crewErrorRetries, 0);
    const checked = await factCheck(renderReport(facts), shiftDir);
    assert.deepEqual(checked.mismatches, []);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('the summary uses "was" for a single retried Tirion run', () => {
  const summaryOf = (crewErrorRetries) => renderReport({
    shiftId: 's1', counts: { tried: 1, proven: 1, refused: 0, crewErrors: 1, restarts: 0, plannedKills: 0, unplannedCrashes: 0, crewErrorRetries },
    fixes: [], incidents: [], rules: [], timeSplit: { fixingSeconds: 0, provingSeconds: 0 }, wallClockSeconds: null,
  });
  assert.match(summaryOf(1), /1 Tirion run was retried after crew errors\./);
  assert.match(summaryOf(2), /2 Tirion runs were retried after crew errors\./);
});

test('historical run without memory evidence omits inferred memory counts', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-history-'));
  try {
    const shiftDir = join(tmp, 'shift');
    cpSync('runs/2026-12-19T1623-shift', shiftDir, { recursive: true });
    const facts = await collectFacts(shiftDir);
    assert.equal(facts.memory, undefined);
    const md = renderReport(facts);
    assert.equal(md.includes('Crew memory:'), false);
    const checked = await factCheck(md, shiftDir);
    assert.equal(checked.passed, true);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('memory reporting uses persisted per-fix counters and dedupes mirrored writes', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-memory-'));
  try {
    const shiftDir = join(tmp, 'shift');
    const fixDir = join(shiftDir, 'fix-01');
    mkdirSync(fixDir, { recursive: true });
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({ shiftId: 's1', fixes: [{ runId: 'fix-01', issueKey: 'k1', outcome: 'refused' }] }));
    writeFileSync(join(shiftDir, 'log.jsonl'), JSON.stringify({ event: 'shift.memory_written', id: 'shift-id', kind: 'weak-tests', file: 'src/a.js', target: 'x', message: 'same write' }));
    writeFileSync(join(fixDir, 'state.json'), JSON.stringify({ runId: 'fix-01', steps: {
      scout_pick: { recalledMemories: 4, memoryPicks: 2, issue: { rule: 'S1', file: 'src/a.js', line: 1 } },
      prover_land: { outcome: 'refused', failedAt: 'mutation' },
    } }));
    writeFileSync(join(fixDir, 'log.jsonl'), JSON.stringify({ event: 'memory.written', id: 'fix-id', kind: 'weak-tests', file: 'src/a.js', target: 'x', message: 'same write' }));
    const facts = await collectFacts(shiftDir);
    assert.deepEqual(facts.memory, { recalled: 4, picks: 2, written: 1, kinds: { 'weak-tests': 1, 'untested-line': 0, 'tirion-struggled': 0, proven: 0 } });
    const md = renderReport(facts);
    const checked = await factCheck(md, shiftDir);
    assert.equal(checked.passed, true);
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

test('V2 report evaluation rejects altered saved-evidence claims in isolated fixture copies', async () => {
  const source = 'runs/2026-12-19T1623-shift';
  const cases = [
    ['truthful control', (md) => md, true],
    ['swapped totals', (md) => md.replace('"tried":175', '"tried":69'), false],
    ['invented scan', (md) => md.replace('gate OK', 'gate ERROR'), false],
    ['wrong repo or staging branch', (md) => md.replaceAll('night-shift/staging', 'untrusted/staging').replaceAll('MohanaKrishna090033/', 'someone-else/'), false],
    ['omitted planned crash', (md) => md.replace('1 planned kill', '0 planned kills'), false],
    ['90 percent mutation with surviving changed-line fault claimed proven', (md) => md.replace('24/24', '9/10'), false],
  ];

  for (const [label, edit, expected] of cases) {
    const tmp = await mkdtemp(join(tmpdir(), 'gs-report-eval-'));
    try {
      const shiftDir = join(tmp, 'saved-fixture');
      cpSync(source, shiftDir, { recursive: true });
      const facts = await collectFacts(shiftDir);
      const report = edit(renderReport(facts));
      const result = await factCheck(report, shiftDir);
      assert.equal(result.passed, expected, `${label}: ${JSON.stringify(result.mismatches.slice(0, 2))}`);
      assert.ok(result.checked > 0, `${label} performed no checks`);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }
});

test('the preserved historic report passes from a read-only render', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-readonly-'));
  try {
    const shiftDir = join(tmp, 'saved-fixture');
    cpSync('runs/2026-12-19T1623-shift', shiftDir, { recursive: true });
    const report = readFileSync('runs/2026-12-19T1623-shift/report.md', 'utf8');
    const result = await factCheck(report, shiftDir);
    assert.equal(result.passed, true, JSON.stringify(result.mismatches.slice(0, 3)));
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

  // Skip when ahead_by is 0 via injectable git
  const calls0 = [];
  const gh0 = async (bin, args) => {
    calls0.push(args);
    return { code: 0, stdout: '', stderr: '' };
  };
  const git0 = async (args, cwd) => {
    assert.deepEqual(args, ['rev-list', '--count', 'master..night-shift/staging']);
    return '0\n';
  };
  const skipped0 = await openHandoverPr({ config, reportPath: '/path/report.md', shiftId: 's1', gh: gh0, git: git0 });
  assert.equal(skipped0.action, 'skipped');
  assert.equal(skipped0.reason, 'no commits ahead');
  assert.equal(calls0.length, 0);

  // Create when ahead_by > 0 and no open PR
  const callsCreate = [];
  const ghCreate = async (bin, args) => {
    callsCreate.push(args);
    if (args[0] === 'api' && args[1].includes('/pulls?state=open')) return { code: 0, stdout: '[]\n', stderr: '' };
    if (args[0] === 'pr' && args[1] === 'create') return { code: 0, stdout: 'https://github.com/foo/bar/pull/1\n', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const git2 = async () => '2\n';
  const created = await openHandoverPr({ config, reportPath: '/path/report.md', shiftId: '2026-12-18T0909-shift', gh: ghCreate, git: git2 });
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
    if (args[0] === 'api' && args[1].includes('/pulls?state=open')) return { code: 0, stdout: JSON.stringify([{ number: 42, html_url: 'https://github.com/foo/bar/pull/42' }]), stderr: '' };
    if (args[0] === 'api' && args[1] === '--method' && args[2] === 'PATCH') return { code: 0, stdout: '', stderr: '' };
    if (args[0] === 'api' && args[1] === '--method' && args[2] === 'POST') return { code: 0, stdout: '', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const updated = await openHandoverPr({ config, reportPath: '/path/report.md', shiftId: '2026-12-18T0909-shift', gh: ghUpdate, git: git2 });
  assert.equal(updated.action, 'updated');
  assert.equal(updated.url, 'https://github.com/foo/bar/pull/42');
  assert.deepEqual(callsUpdate[0], ['api', 'repos/MohanaKrishna090033/validator.js/pulls?state=open&head=MohanaKrishna090033:night-shift/staging&base=master']);
  assert.equal(callsUpdate[1][0], 'api');
  assert.equal(callsUpdate[1][3], 'repos/MohanaKrishna090033/validator.js/pulls/42');
  assert.equal(callsUpdate[2][0], 'api');
  assert.equal(callsUpdate[2][3], 'repos/MohanaKrishna090033/validator.js/issues/42/comments');
});

test('huge report gets per-target body under cap with truncation marker', () => {
  const shiftId = '2026-12-19T1623-shift';
  const facts = {
    shiftId,
    startedAt: '2026-12-19T16:23:00.000Z',
    counts: { tried: 2000, proven: 1500, refused: 500 },
    targets: [{ name: 'huge-target', seen: 2000, tried: 2000, proven: 1500, refused: 500, crewErrors: 0 }],
    fixes: Array.from({ length: 1500 }, (_, i) => ({
      n: i + 1,
      runId: `fix-${i + 1}`,
      target: 'huge-target',
      issue: { rule: `javascript:S${1000 + i}`, file: `src/file_${i}.js`, line: 10 },
      outcome: 'proven',
      commit: '1234567890abcdef',
      landed: true,
      testsPassing: 50,
      mutation: { killed: 5, total: 5 },
      sonar: { issueGone: true, newIssueCount: 0, gate: 'OK' },
      stagingConfirmed: true,
    })),
    incidents: [],
    rules: [],
    timeSplit: { fixingSeconds: 100, provingSeconds: 200 },
  };

  const body = renderTargetReport(facts, 'huge-target');
  assert.ok(body.length <= 60500, `Body length ${body.length} exceeded cap`);
  assert.match(body, /… \(truncated; full report: https:\/\/github\.com\/MohanaKrishna090033\/graveyard-shift\/blob\/main\/runs\/2026-12-19T1623-shift\/report\.md\)/);
  assert.equal(body.includes('<!-- graveyard-shift-facts'), false, 'PR body should not contain facts JSON comment');
});

test('per-target PR opening skips dayjs with 0 ahead and uses target dir/repo', async () => {
  const config = {
    ghBin: '/usr/bin/gh',
    openPr: true,
    targets: [
      { name: 'validator.js', repo: 'MohanaKrishna090033/validator.js', mainBranch: 'master', stagingBranch: 'night-shift/staging', dir: '/repos/validator' },
      { name: 'dayjs', repo: 'MohanaKrishna090033/dayjs', mainBranch: 'master', stagingBranch: 'night-shift/staging', dir: '/repos/dayjs' },
    ],
  };

  const gitCalls = [];
  const gitMock = async (args, cwd) => {
    gitCalls.push({ args, cwd });
    if (cwd === '/repos/validator') return '2\n';
    if (cwd === '/repos/dayjs') return '0\n';
    return '0\n';
  };

  const ghCalls = [];
  const ghMock = async (bin, args) => {
    ghCalls.push(args);
    if (args[0] === 'api' && args[1].includes('/pulls?state=open')) return { code: 0, stdout: '[]\n', stderr: '' };
    if (args[0] === 'pr' && args[1] === 'create') return { code: 0, stdout: 'https://github.com/MohanaKrishna090033/validator.js/pull/99\n', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };

  const facts = {
    shiftId: '2026-12-19T1623-shift',
    startedAt: '2026-12-19T16:23:00.000Z',
    counts: { tried: 2, proven: 2, refused: 0 },
    targets: [
      { name: 'validator.js', repo: 'MohanaKrishna090033/validator.js', seen: 2, tried: 2, proven: 2, refused: 0, crewErrors: 0 },
      { name: 'dayjs', repo: 'MohanaKrishna090033/dayjs', seen: 0, tried: 0, proven: 0, refused: 0, crewErrors: 0 },
    ],
    fixes: [
      { n: 1, runId: 'fix-01', target: 'validator.js', landed: true, commit: 'abc1234' },
      { n: 2, runId: 'fix-02', target: 'validator.js', landed: true, commit: 'def5678' },
    ],
    incidents: [],
    rules: [],
    timeSplit: { fixingSeconds: 10, provingSeconds: 20 },
  };

  const result = await openHandoverPr({
    config,
    reportPath: '/path/report.md',
    shiftId: '2026-12-19T1623-shift',
    gh: ghMock,
    git: gitMock,
    facts,
  });

  assert.equal(result.prs.length, 2);
  assert.equal(result.prs[0].target, 'validator.js');
  assert.equal(result.prs[0].action, 'created');
  assert.equal(result.prs[0].url, 'https://github.com/MohanaKrishna090033/validator.js/pull/99');

  assert.equal(result.prs[1].target, 'dayjs');
  assert.equal(result.prs[1].action, 'skipped');
  assert.equal(result.prs[1].reason, 'no commits ahead');

  assert.deepEqual(gitCalls, [
    { args: ['rev-list', '--count', 'master..night-shift/staging'], cwd: '/repos/validator' },
    { args: ['rev-list', '--count', 'master..night-shift/staging'], cwd: '/repos/dayjs' },
  ]);

  const ghRepos = ghCalls.filter((args) => args[0] === 'pr').map((args) => args[args.indexOf('--repo') + 1]);
  assert.deepEqual(ghRepos, ['MohanaKrishna090033/validator.js']);
});

test('report uses ExcelJS lib/ policy for committed and proposed paths', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-v2-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({
      shiftId: 's1', tirionCalls: 1, fixes: [{ runId: 'fix-01', target: 'exceljs', outcome: 'proven' }],
      policy: { version: 2, limits: { maxChangedLines: 20, maxTirionCalls: 10 }, targets: { exceljs: { allowedPaths: ['lib/'] } } },
    }));
    writeFileSync(join(shiftDir, 'fix-01', 'state.json'), JSON.stringify({ steps: {
      scout_pick: { target: 'exceljs', issue: { key: 'k', file: 'lib/worksheet.js', line: 2 } },
      surgeon_fix: { ok: true, commit: 'abc', file: 'lib/worksheet.js', linesChanged: 1 },
      prover_land: { landed: true, outcome: 'proven' },
    } }));
    const config = { maxChangedLines: 20, targets: [{ name: 'exceljs', dir: '/repos/exceljs', allowedPaths: ['lib/'] }] };
    const git = async (args) => {
      if (args[0] === 'show' && args[1] === '--numstat') return '1\t1\tlib/worksheet.js';
      if (args[0] === 'log') return 'Every code change written by Tirion';
      return '';
    };
    const facts = await collectFacts(shiftDir, { config, git });
    const paths = facts.rules.find((rule) => rule.rule === 'Only allowed paths touched');
    const source = facts.rules.find((rule) => rule.rule === 'No edits to tests, config or dependencies');
    assert.equal(paths.checked, 1);
    assert.equal(paths.broken, 0);
    assert.equal(source.checked, 1);
    assert.equal(source.broken, 0);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('report does not borrow target 1 policy for an unknown target', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-v2-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({
      shiftId: 's1', fixes: [{ runId: 'fix-01', target: 'unknown', outcome: 'refused' }],
      policy: { version: 2, targets: { validator: { allowedPaths: ['src/'] }, exceljs: { allowedPaths: ['lib/'] } } },
    }));
    writeFileSync(join(shiftDir, 'fix-01', 'state.json'), JSON.stringify({ steps: {
      scout_pick: { target: 'unknown', issue: { key: 'k', file: 'lib/a.js', line: 1 } },
    } }));
    const config = { targets: [
      { name: 'validator', dir: '/repos/validator', allowedPaths: ['src/'] },
      { name: 'exceljs', dir: '/repos/exceljs', allowedPaths: ['lib/'] },
    ] };
    const facts = await collectFacts(shiftDir, { config });
    const rule = facts.rules.find((entry) => entry.rule === 'Only allowed paths touched');
    assert.equal(rule.checked, 0);
    assert.equal(rule.broken, 0);
    assert.match(rule.note, /no matching target policy/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('report uses landed commit diff, not stale pre-hook size', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-v2-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({
      shiftId: 's1', fixes: [{ runId: 'fix-01', target: 'validator', outcome: 'proven' }],
      policy: { version: 2, limits: { maxChangedLines: 2, maxTirionCalls: 10 }, targets: { validator: { allowedPaths: ['src/'] } } },
    }));
    writeFileSync(join(shiftDir, 'fix-01', 'state.json'), JSON.stringify({ steps: {
      scout_pick: { target: 'validator', issue: { key: 'k', file: 'src/a.js', line: 1 } },
      surgeon_fix: { ok: true, commit: 'abc', file: 'src/a.js', linesChanged: 1 },
      prover_land: { landed: true, outcome: 'proven' },
    } }));
    const config = { targets: [{ name: 'validator', dir: '/repos/validator', allowedPaths: ['src/'] }] };
    const git = async (args) => args[0] === 'show' && args[1] === '--numstat' ? '3\t0\tsrc/a.js' : 'Every code change written by Tirion';
    const facts = await collectFacts(shiftDir, { config, git });
    const rule = facts.rules.find((entry) => entry.rule === 'One file, small diff');
    assert.equal(rule.checked, 1);
    assert.equal(rule.broken, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('historical report leaves Tirion cap unknown without saved policy', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-v2-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(shiftDir, { recursive: true });
    writeFileSync(join(shiftDir, 'shift.json'), JSON.stringify({ shiftId: 's1', tirionCalls: 999, fixes: [] }));
    const facts = await collectFacts(shiftDir, { config: { maxTirionCalls: 1, targets: [{ name: 'validator', allowedPaths: ['src/'] }] } });
    const rule = facts.rules.find((entry) => entry.rule === 'Tirion call cap respected');
    assert.equal(rule.checked, 0);
    assert.equal(rule.broken, 0);
    assert.match(rule.note, /historical shift has no saved Tirion call cap/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('teamwork merge dedupes events and runs in-process check without throwing', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-'));
  try {
    const shiftDir = join(tmp, 'shift');
    const fix1 = join(shiftDir, 'fix-01');
    const fix2 = join(shiftDir, 'fix-02');
    mkdirSync(fix1, { recursive: true });
    mkdirSync(fix2, { recursive: true });
    const now = new Date().toISOString();
    writeFileSync(join(fix1, 'trace.json'), JSON.stringify([{ id: 'e1', timestamp: now, kind: 'agent.message.sent', data: { message: { id: 'm1', from: { id: 'a', kind: 'agent' }, to: { id: 'b', kind: 'agent' }, contentSummary: '1' } } }]));
    writeFileSync(join(fix2, 'trace.json'), JSON.stringify([{ id: 'e2', timestamp: now, kind: 'agent.message.sent', data: { message: { id: 'm2', from: { id: 'a', kind: 'agent' }, to: { id: 'b', kind: 'agent' }, contentSummary: '2' } } }]));

    const merged = mergeTraces(shiftDir);
    assert.equal(merged.events, 2);
    const traceEvents = JSON.parse(readFileSync(merged.path, 'utf8'));
    assert.deepEqual(traceEvents.map((e) => e.id), ['e1', 'e2']);

    const check = await runTeamworkCheck({ shiftDir });
    assert.ok(typeof check.passed === 'boolean');
    assert.ok(check.status !== undefined);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
