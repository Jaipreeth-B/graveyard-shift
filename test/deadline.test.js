import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deadlineTimeoutMs } from '../src/shift/proof-timing.js';
import * as P from '../src/crew/prover.js';
import { prove as realProve } from '../src/crew/prover.js';
import { collectFacts } from '../src/report/facts.js';
import { factCheck } from '../src/report/fact-check.js';
import { renderReport } from '../src/report/render.js';
import { g, world, ok } from './fixtures/night-harness.js';

function clock(start) {
  let time = start.getTime();
  const now = () => new Date(time);
  now.advance = (seconds) => { time += seconds * 1000; };
  return now;
}

function ledger(dir, deadline) {
  writeFileSync(join(dir, 'shift.json'), JSON.stringify({
    shiftId: '2026-12-19T0000-deadline', startedAt: '2026-12-19T00:00:00.000Z', deadline,
    options: { hours: 1, stagingScan: false, drill: 'off' }, clockedIn: true, crewErrors: 0,
    crewErrorStreak: 0, tirionCalls: 0, spendUsd: 0, fallbackSpendUsd: 0, provider: 'main', attempts: [], fixes: [],
  }));
}

test('deadline after the first failed call records one crew error and no refusal', async () => {
  const h = world(['deadline-first']);
  const now = clock(new Date('2026-12-19T00:00:00.000Z'));
  h.runners['deadline-first'] = () => {
    now.advance(800);
    return { exitCode: 1, status: 'failed', durationMs: 1, stderr: 'failed', stdout: '{}' };
  };
  try {
    const out = await h.runShift({ config: h.config, shiftId: '2026-12-19T0000-deadline', options: { hours: 0.2, stagingScan: false, drill: 'off' }, deps: { ...h.deps, now, report: false } });
    const fixes = JSON.parse(readFileSync(join(h.runsDir, '2026-12-19T0000-deadline', 'shift.json'))).fixes;
    const refused = existsSync(join(h.runsDir, 'refuse-list.json'))
      ? JSON.parse(readFileSync(join(h.runsDir, 'refuse-list.json')))
      : { issues: {} };
    assert.equal(h.calls.length, 1);
    assert.equal(fixes[0].outcome, 'crew_error');
    assert.match(fixes[0].reason, /deadline/i);
    assert.deepEqual(refused, { issues: {} });
    assert.equal(out.stopReason, 'deadline passed');
  } finally { h.cleanup(); }
});

test('successful Tirion call that reaches the deadline becomes crew_error before proof and fact-checks cleanly', async () => {
  const h = world(['deadline-proof']);
  const now = clock(new Date('2026-12-19T00:00:00.000Z'));
  const execs = [];
  h.runners['deadline-proof'] = async () => {
    now.advance(800);
    return ok(h.targets['deadline-proof'].dir)({ task: 'File: src/f1.js' });
  };
  const exec = async (cmd, args, opts) => { execs.push({ cmd, limit: opts?.timeoutMs }); return h.exec(cmd, args, opts); };
  const prove = (args) => realProve({ ...args, exec, scan: h.scan });
  try {
    const out = await h.runShift({ config: h.config, shiftId: '2026-12-19T0002-deadline', options: { hours: 0.2, stagingScan: false, drill: 'off' }, deps: { ...h.deps, now, prove, report: false } });
    const shiftDir = join(h.runsDir, '2026-12-19T0002-deadline');
    const fixes = JSON.parse(readFileSync(join(shiftDir, 'shift.json'))).fixes;
    const refused = existsSync(join(h.runsDir, 'refuse-list.json')) ? JSON.parse(readFileSync(join(h.runsDir, 'refuse-list.json'))) : { issues: {} };
    assert.equal(h.calls.length, 1);
    assert.equal(execs.length, 0);
    assert.equal(h.sonar.comments.length, 0);
    assert.equal(fixes[0].outcome, 'crew_error');
    assert.equal(refused.issues?.['KEYgsaudit-deadline-proof_f1.js'], undefined);
    assert.equal(out.stopReason, 'deadline passed');
    const facts = await collectFacts(shiftDir, { config: h.config });
    const draft = renderReport(facts, { targetRepo: 'x/deadline-proof' });
    const checked = await factCheck(draft, shiftDir, { config: h.config });
    assert.deepEqual(checked.mismatches, []);
  } finally { h.cleanup(); }
});

test('deadline during landing still completes the proven landing with a normal staging limit', async () => {
  const h = world(['deadline-land']);
  const now = clock(new Date('2026-12-19T00:00:00.000Z'));
  const stagingScans = [];
  h.runners['deadline-land'] = () => async () => ok(h.targets['deadline-land'].dir)({ task: 'File: src/f1.js' });
  const land = async (args) => {
    now.advance(800);
    return P.land({ ...args, scan: async (opts) => { stagingScans.push(opts); return h.scan(opts); } });
  };
  try {
    const out = await h.runShift({ config: h.config, shiftId: '2026-12-19T0003-deadline', options: { hours: 0.2, stagingScan: false, drill: 'off' }, deps: { ...h.deps, now, land, report: false } });
    assert.equal(out.stopReason, 'deadline passed');
    assert.equal(h.sonar.comments.length, 1);
    assert.equal(stagingScans.at(-1).timeoutMs, h.config.commandTimeoutMs);
    assert.equal(Number(g(h.targets['deadline-land'].dir, 'rev-list', '--count', 'master..origin/night-shift/staging')), 1);
  } finally { h.cleanup(); }
});

test('a rejected first push retries proven landing after the deadline without another Tirion call', async () => {
  const h = world(['deadline-push']);
  const now = clock(new Date('2026-12-19T00:00:00.000Z'));
  const hook = join(h.targets['deadline-push'].bare, 'hooks', 'pre-receive');
  const flag = join(h.root, 'push-seen');
  writeFileSync(hook, `#!/bin/sh\nif [ ! -f '${flag}' ]; then touch '${flag}'; exit 1; fi\nexit 0\n`);
  const { chmodSync } = await import('node:fs');
  chmodSync(hook, 0o755);
  h.runners['deadline-push'] = () => async () => ok(h.targets['deadline-push'].dir)({ task: 'File: src/f1.js' });
  let first = true;
  const land = async (args) => {
    try { return await P.land({ ...args, scan: h.scan }); }
    catch (err) { if (first) { first = false; now.advance(800); } throw err; }
  };
  try {
    const out = await h.runShift({ config: h.config, shiftId: '2026-12-19T0004-deadline', options: { hours: 0.2, stagingScan: false, drill: 'off' }, deps: { ...h.deps, now, land, report: false } });
    assert.equal(out.counts.proven, 1);
    assert.equal(h.calls.length, 1);
    assert.equal(h.sonar.comments.length, 1);
    assert.equal(Number(g(h.targets['deadline-push'].dir, 'rev-list', '--count', 'master..origin/night-shift/staging')), 1);
  } finally { h.cleanup(); }
});

test('restart after a passed deadline records an unfinished unproven fix without calling Tirion', async () => {
  const h = world(['deadline-resume']);
  const shiftId = '2026-12-19T0001-deadline';
  const shiftDir = join(h.runsDir, shiftId);
  mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
  ledger(shiftDir, '2026-12-18T23:59:00.000Z');
  writeFileSync(join(shiftDir, 'fix-01', 'state.json'), JSON.stringify({ target: 'deadline-resume', steps: { scout_pick: { issue: { key: 'issue-1', rule: 'javascript:S7773', file: 'src/f1.js', line: 2 } } } }));
  const now = clock(new Date('2026-12-19T00:02:00.000Z'));
  try {
    const out = await h.runShift({ config: h.config, shiftId, deps: { ...h.deps, now, report: false } });
    const state = JSON.parse(readFileSync(join(shiftDir, 'shift.json')));
    assert.equal(h.calls.length, 0);
    assert.equal(state.fixes[0].outcome, 'crew_error');
    assert.match(state.fixes[0].reason, /deadline/i);
    assert.equal(out.stopReason, 'deadline passed');
    assert.ok(existsSync(join(shiftDir, 'done.json')));
  } finally { h.cleanup(); }
});

test('nine minutes left starts no fix, while eleven minutes left starts exactly one', async () => {
  const short = world(['deadline-short']);
  const shortNow = clock(new Date('2026-12-19T00:00:00.000Z'));
  try {
    const out = await short.runShift({ config: short.config, shiftId: '2026-12-19T0005-deadline', options: { hours: 0.15, stagingScan: false, drill: 'off' }, deps: { ...short.deps, now: shortNow, report: false } });
    assert.equal(short.calls.length, 0);
    assert.equal(out.stopReason, 'report reserve reached');
  } finally { short.cleanup(); }
  const long = world(['deadline-long']);
  const longNow = clock(new Date('2026-12-19T00:00:00.000Z'));
  long.runners['deadline-long'] = () => () => ok(long.targets['deadline-long'].dir)({ task: 'File: src/f1.js' });
  try {
    const out = await long.runShift({ config: long.config, shiftId: '2026-12-19T0006-deadline', options: { hours: 11 / 60, maxFixes: 1, stagingScan: false, drill: 'off' }, deps: { ...long.deps, now: longNow, report: false } });
    assert.equal(long.calls.length, 1);
    assert.equal(out.counts.proven, 1);
  } finally { long.cleanup(); }
});

test('a crash after proof resumes late landing once without repeating Tirion or proof', async () => {
  const h = world(['deadline-crash-land']);
  const shiftId = '2026-12-19T0009-deadline';
  const now = clock(new Date('2026-12-19T00:00:00.000Z'));
  const execs = [];
  h.runners['deadline-crash-land'] = () => () => ok(h.targets['deadline-crash-land'].dir)({ task: 'File: src/f1.js' });
  const exec = async (cmd, args, opts) => { if (cmd === 'true' || /stryker/.test(cmd)) execs.push({ cmd, limit: opts.timeoutMs }); return h.exec(cmd, args, opts); };
  const prove = (args) => realProve({ ...args, exec, scan: h.scan });
  let firstLand = true;
  const land = async (args) => {
    if (firstLand) { firstLand = false; throw new Error('simulated landing crash'); }
    return h.deps.land(args);
  };
  try {
    await assert.rejects(() => h.runShift({ config: h.config, shiftId, options: { hours: 0.2, stagingScan: false, drill: 'off' }, deps: { ...h.deps, now, prove, land, report: false, onLog: (entry) => { if (entry.event === 'shift.crew_error') throw new Error('simulated supervisor death'); } } }));
    writeFileSync(join(h.runsDir, shiftId, 'lock'), '999999\n');
    now.advance(7200);
    const beforeExecs = execs.length;
    const out = await h.runShift({ config: h.config, shiftId, deps: { ...h.deps, now, prove, land, report: false } });
    const ledgerData = JSON.parse(readFileSync(join(h.runsDir, shiftId, 'shift.json')));
    assert.equal(out.counts.proven, 1);
    assert.equal(ledgerData.fixes[0].outcome, 'proven');
    assert.equal(h.calls.length, 1);
    assert.equal(execs.length, beforeExecs);
    assert.equal(h.sonar.comments.length, 1);
    assert.equal(Number(g(h.targets['deadline-crash-land'].dir, 'rev-list', '--count', 'master..origin/night-shift/staging')), 1);
  } finally { h.cleanup(); }
});

test('restart after the deadline completes a saved honest refusal without proof or Tirion', async () => {
  const h = world(['deadline-refusal']);
  const shiftId = '2026-12-19T0007-deadline';
  const shiftDir = join(h.runsDir, shiftId);
  mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
  ledger(shiftDir, '2026-12-18T23:59:00.000Z');
  writeFileSync(join(shiftDir, 'fix-01', 'state.json'), JSON.stringify({ target: 'deadline-refusal', steps: {
    scout_pick: { issue: { key: 'issue-refusal', rule: 'javascript:S7773', file: 'src/f1.js', line: 2, message: 'Prefer Number.parseInt' } },
    surgeon_fix: { ok: true, branch: 'night-shift/fix-refusal', commit: 'not-used' },
    prover_prove: { proven: false, failedAt: 'mutation', reason: 'a fake bug survived', evidence: {} },
  } }));
  const now = clock(new Date('2026-12-19T00:02:00.000Z'));
  try {
    const out = await h.runShift({ config: h.config, shiftId, deps: { ...h.deps, now, report: false } });
    const state = JSON.parse(readFileSync(join(shiftDir, 'fix-01', 'state.json')));
    assert.equal(h.calls.length, 0);
    assert.equal(state.steps.prover_land.outcome, 'refused');
    assert.equal(out.stopReason, 'deadline passed');
  } finally { h.cleanup(); }
});

test('700 seconds left clips each proof command at its own start and shrinks the limits', async () => {
  const h = world(['deadline-shrink']);
  const now = clock(new Date('2026-12-19T00:00:00.000Z'));
  const starts = [];
  const record = (limit) => { const left = 700000 - (now().getTime() - new Date('2026-12-19T00:00:00.000Z').getTime()); starts.push({ limit, left }); now.advance(100); };
  h.runners['deadline-shrink'] = () => () => ok(h.targets['deadline-shrink'].dir)({ task: 'File: src/f1.js' });
  const exec = async (cmd, args, opts) => {
    if (cmd === 'true' || /stryker/.test(cmd)) record(opts.timeoutMs);
    return h.exec(cmd, args, opts);
  };
  const scan = async (opts) => {
    if (opts.branch?.startsWith('night-shift/fix-') || opts.pullRequest) record(opts.timeoutMs);
    return h.scan(opts);
  };
  const prove = (args) => realProve({ ...args, exec, scan });
  try {
    await h.runShift({ config: h.config, shiftId: '2026-12-19T0008-deadline', options: { hours: 700 / 3600, maxFixes: 1, stagingScan: false, drill: 'off' }, deps: { ...h.deps, now, prove, report: false } });
    assert.equal(starts.length, 4);
    assert.ok(starts.every(({ limit, left }) => limit > 0 && limit <= left));
    assert.ok(starts.every((entry, i) => i === 0 || entry.limit < starts[i - 1].limit));
  } finally { h.cleanup(); }
});

test('runOneFix without a shift deadline passes the configured limit to test and Stryker', async () => {
  const h = world(['deadline-direct']);
  const target = h.targets['deadline-direct'];
  const limits = [];
  const config = { ...h.config, ...target.entry, currentTarget: target.entry, targetDir: target.dir, targetProjectKey: target.entry.key, targetTestCommand: ['true'], strykerConfigPath: '/dev/null', runsDir: h.runsDir, commandTimeoutMs: 900000 };
  h.runners['deadline-direct'] = () => () => ok(target.dir)({ task: 'File: src/f1.js' });
  const exec = async (cmd, args, opts) => {
    if (cmd === 'true' || /stryker/.test(cmd)) limits.push(opts.timeoutMs);
    return h.exec(cmd, args, opts);
  };
  const prove = (args) => realProve({ ...args, exec, scan: h.scan });
  try {
    const result = await h.runOneFix({ config, deps: { ...h.deps, prove }, runId: 'fix-01' });
    assert.equal(result.status, 'finished');
    assert.deepEqual(limits, [900000, 900000]);
  } finally { h.cleanup(); }
});

test('deadline limits are computed at each command start and no-deadline runs stay unchanged', () => {
  const now = clock(new Date('2026-12-19T00:00:00.000Z'));
  const config = { commandTimeoutMs: 900000, deadline: '2026-12-19T00:11:40.000Z' };
  assert.equal(deadlineTimeoutMs(config, now), 700000);
  now.advance(100);
  assert.equal(deadlineTimeoutMs(config, now), 600000);
  assert.equal(deadlineTimeoutMs({ commandTimeoutMs: 900000 }, now), 900000);
});
