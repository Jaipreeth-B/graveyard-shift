import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { openRunDir } from '../src/run/run-dir.js';
import { runShift } from '../src/shift/shift.js';
import { excludedKeys, loadForecast, retryKeys } from '../src/shift/forecast.js';

function fakeGit() {
  return (args) => {
    if (args[0] === 'rev-parse') throw new Error('no MERGE_HEAD');
    return '';
  };
}

function shiftDeps(pools, outcomes = {}) {
  const tried = [];
  const runOneFix = async ({ config, deps, runId }) => {
    const rd = openRunDir({ runsDir: config.runsDir, runId, now: deps.now });
    let issue = rd.readState().steps.scout_pick?.issue;
    if (issue === undefined) {
      issue = (pools[config.targetProjectKey] ?? []).find((candidate) => !deps.exclude.includes(candidate.key)) ?? null;
      rd.saveStep('scout_pick', { issue, target: config.currentTarget?.name, candidates: issue ? 1 : 0 });
    }
    if (!issue) {
      rd.saveStep('prover_land', { outcome: 'nothing to land', reason: 'no issue picked' });
      rd.writeDone({ outcome: 'nothing to land' });
      return { status: 'finished', state: rd.readState() };
    }
    tried.push(issue.key);
    if (outcomes[issue.key] === 'refused') {
      rd.saveStep('prover_prove', { proven: false });
      rd.saveStep('prover_land', { outcome: 'refused', reason: 'proof failed', failedAt: 'mutation' });
      rd.writeDone({ outcome: 'refused' });
    } else {
      rd.saveStep('prover_prove', { proven: true, evidence: { mutation: { score: 1, total: 1 } } });
      rd.saveStep('prover_land', { outcome: 'proven', reason: 'ok', stagingConfirm: { issueClosed: true } });
      rd.writeDone({ outcome: 'proven' });
    }
    return { status: 'finished', state: rd.readState() };
  };
  return { runOneFix, tried };
}

async function readLines(path) {
  return (await readFile(path, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

async function writeForecast(runsDir, targets, measuredAt = '2026-12-17T20:00:00.000Z') {
  await writeFile(join(runsDir, 'forecast.json'), JSON.stringify({ version: 1, measuredAt, targets }));
}

async function forecastSetup() {
  const runsDir = await mkdtemp(join(tmpdir(), 'gs-forecast-shift-'));
  const config = loadConfig({ HOME: '/home/x', RUNS_DIR: runsDir, OPEN_PR: '0', OMEGA_BIN: join(runsDir, 'no-omega') });
  const targets = [
    { name: 'a', key: 'a', dir: join(runsDir, 'a'), stagingBranch: 'staging', repo: 'a' },
    { name: 'b', key: 'b', dir: join(runsDir, 'b'), stagingBranch: 'staging', repo: 'b' },
  ];
  return { runsDir, config: { ...config, targets } };
}

test('forecast loader and helpers are fail-closed and implement both passes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs-forecast-'));
  try {
    assert.equal(loadForecast(join(dir, 'missing.json')), null);
    await writeFile(join(dir, 'broken.json'), '{broken');
    assert.equal(loadForecast(join(dir, 'broken.json')).forecast, null);
    await writeFile(join(dir, 'wrong.json'), JSON.stringify({ version: 2, targets: {} }));
    assert.match(loadForecast(join(dir, 'wrong.json')).reason, /version 1/);
    const forecast = { version: 1, targets: { app: { issues: {
      P: { verdict: 'provable', retry: 'old refusal' }, W: { verdict: 'weak' }, I: { verdict: 'impossible' },
    } } } };
    assert.deepEqual(excludedKeys(forecast, 'app', 1).sort(), ['I', 'W']);
    assert.deepEqual(excludedKeys(forecast, 'app', 2), ['I']);
    assert.deepEqual(retryKeys(forecast, 'app'), ['P']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('runShift tries provable issues across targets before weak issues and never impossible ones', async () => {
  const { runsDir, config } = await forecastSetup();
  try {
    await writeFile(join(runsDir, 'forecast.json'), JSON.stringify({ version: 1, measuredAt: '2026-12-17T20:00:00.000Z', targets: {
      a: { issues: { AP: { verdict: 'provable' }, AW: { verdict: 'weak' }, AI: { verdict: 'impossible' } } },
      b: { issues: { BP: { verdict: 'provable' }, BW: { verdict: 'weak' }, BI: { verdict: 'impossible' } } },
    } }));
    const deps = shiftDeps({ a: [{ key: 'AP' }, { key: 'AW' }, { key: 'AI' }], b: [{ key: 'BP' }, { key: 'BW' }, { key: 'BI' }] });
    await runShift({ config, shiftId: 'forecast-order', deps: { ...deps, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off' } });
    assert.deepEqual(deps.tried, ['AP', 'BP', 'AW', 'BW']);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('retry uses a stale refusal but a newer refusal remains excluded, and Prover still decides', async () => {
  const { runsDir, config } = await forecastSetup();
  try {
    await writeFile(join(runsDir, 'forecast.json'), JSON.stringify({ version: 1, measuredAt: '2026-12-17T20:00:00.000Z', targets: {
      a: { issues: { P: { verdict: 'provable', retry: 'old refusal' } } }, b: { issues: {} },
    } }));
    await writeFile(join(runsDir, 'refuse-list.json'), JSON.stringify({ issues: { P: {
      reason: 'old', refusedAt: '2026-12-17T19:00:00.000Z', shiftId: 'old', fix: 'old/fix-01',
    } } }));
    const first = shiftDeps({ a: [{ key: 'P' }], b: [] }, { P: 'refused' });
    await runShift({ config, shiftId: 'retry-old', deps: { ...first, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off', maxFixes: 1 } });
    assert.deepEqual(first.tried, ['P']);
    const second = shiftDeps({ a: [{ key: 'P' }], b: [] });
    await runShift({ config, shiftId: 'retry-new', deps: { ...second, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off', maxFixes: 1 } });
    assert.deepEqual(second.tried, []);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a restart in pass 2 stays in pass 2, repeats no fix and keeps the snapshot', async () => {
  const { runsDir, config } = await forecastSetup();
  try {
    await writeForecast(runsDir, {
      a: { issues: { AP: { verdict: 'provable' }, AW: { verdict: 'weak' } } },
      b: { issues: { BP: { verdict: 'provable' }, BW: { verdict: 'weak' } } },
    });
    let crashed = false;
    const first = shiftDeps({ a: [{ key: 'AP' }, { key: 'AW' }], b: [{ key: 'BP' }, { key: 'BW' }] });
    const crashOnWeak = (entry) => {
      if (!crashed && entry.event === 'shift.fix_done' && entry.issueKey === 'AW') {
        crashed = true;
        throw new Error('simulated crash during first weak issue');
      }
    };
    await assert.rejects(runShift({ config, shiftId: 'crash-pass-2', deps: { ...first, onLog: crashOnWeak, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off' } }), /simulated crash/);
    await writeForecast(runsDir, {
      a: { issues: { AP: { verdict: 'impossible' }, AW: { verdict: 'impossible' } } },
      b: { issues: { BP: { verdict: 'impossible' }, BW: { verdict: 'impossible' } } },
    }, '2026-12-18T20:00:00.000Z');
    const second = shiftDeps({ a: [{ key: 'AP' }, { key: 'AW' }], b: [{ key: 'BP' }, { key: 'BW' }] });
    await runShift({ config, shiftId: 'crash-pass-2', deps: { ...second, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off' } });
    assert.deepEqual(first.tried, ['AP', 'BP', 'AW']);
    assert.deepEqual(second.tried, ['BW']);
    const lines = await readLines(join(runsDir, 'crash-pass-2', 'log.jsonl'));
    assert.equal(lines.filter((line) => line.event === 'shift.forecast_pass').length, 1);
    assert.equal(loadForecast(join(runsDir, 'crash-pass-2', 'forecast.json')).forecast.targets.a.issues.AW.verdict, 'weak');
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('a restart right after the last pass-1 target was exhausted still goes to pass 2', async () => {
  const { runsDir, config } = await forecastSetup();
  const shiftDir = join(runsDir, 'prepared-pass-1');
  try {
    await writeForecast(runsDir, {
      a: { issues: { AW: { verdict: 'weak' } } }, b: { issues: { BW: { verdict: 'weak' } } },
    });
    await mkdir(shiftDir, { recursive: true });
    await writeFile(join(shiftDir, 'forecast.json'), await readFile(join(runsDir, 'forecast.json')));
    await writeFile(join(shiftDir, 'shift.json'), JSON.stringify({
      shiftId: 'prepared-pass-1', startedAt: '2030-12-17T20:00:00.000+05:30', deadline: '2030-12-18T07:30:00.000+05:30',
      options: { hours: 6.5, maxFixes: null, retryRefused: false, stagingScan: false, drill: 'off' }, clockedIn: true,
      crewErrors: 0, crewErrorStreak: 0, tirionCalls: 0, spendUsd: 0, fallbackSpendUsd: 0, forecastPass: 1,
      provider: 'main', attempts: {}, fixes: [
        { n: 1, runId: 'fix-01', target: 'a', issueKey: 'AP', outcome: 'proven' },
        { n: 2, runId: 'fix-02', target: 'b', issueKey: 'BP', outcome: 'proven' },
      ],
    }));
    await writeFile(join(shiftDir, 'log.jsonl'), `${JSON.stringify({ event: 'shift.target_exhausted', target: 'a', pass: 1 })}\n${JSON.stringify({ event: 'shift.target_exhausted', target: 'b', pass: 1 })}\n`);
    const deps = shiftDeps({ a: [{ key: 'AW' }], b: [{ key: 'BW' }] });
    await runShift({ config, shiftId: 'prepared-pass-1', deps: { ...deps, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off' } });
    assert.deepEqual(deps.tried, ['AW', 'BW']);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('without a usable forecast the picks are the same as before', async () => {
  const cases = [null, '{broken', JSON.stringify({ version: 2, targets: {} })];
  const picks = [];
  for (const [index, content] of cases.entries()) {
    const { runsDir, config } = await forecastSetup();
    try {
      if (content !== null) await writeFile(join(runsDir, 'forecast.json'), content);
      const deps = shiftDeps({ a: [{ key: 'AP' }, { key: 'AW' }], b: [] });
      await runShift({ config, shiftId: `no-forecast-${index}`, deps: { ...deps, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off', maxFixes: 2 } });
      picks.push(deps.tried);
      const lines = await readLines(join(runsDir, `no-forecast-${index}`, 'log.jsonl'));
      assert.equal(lines.some((line) => line.event === 'shift.forecast_pass'), false);
    } finally {
      await rm(runsDir, { recursive: true, force: true });
    }
  }
  assert.deepEqual(picks, [['AP', 'AW'], ['AP', 'AW'], ['AP', 'AW']]);
});

test('a forecast that appears after the first start is ignored on restart', async () => {
  const { runsDir, config } = await forecastSetup();
  try {
    let crashed = false;
    const first = shiftDeps({ a: [{ key: 'AP' }, { key: 'AW' }], b: [] });
    const crash = (entry) => {
      if (!crashed && entry.event === 'shift.fix_done' && entry.issueKey === 'AP') { crashed = true; throw new Error('simulated crash'); }
    };
    await assert.rejects(runShift({ config, shiftId: 'late-forecast', deps: { ...first, onLog: crash, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off' } }), /simulated crash/);
    await writeForecast(runsDir, { a: { issues: { AW: { verdict: 'impossible' } } }, b: { issues: {} } });
    const second = shiftDeps({ a: [{ key: 'AP' }, { key: 'AW' }], b: [] });
    await runShift({ config, shiftId: 'late-forecast', deps: { ...second, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off', maxFixes: 1 } });
    assert.deepEqual(second.tried, ['AW']);
    assert.equal(loadForecast(join(runsDir, 'late-forecast', 'forecast.json')), null);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});

test('--retry-refused with a forecast still skips impossible issues but retries refused ones', async () => {
  const { runsDir, config } = await forecastSetup();
  try {
    await writeForecast(runsDir, { a: { issues: { R: { verdict: 'provable' }, I: { verdict: 'impossible' } } }, b: { issues: {} } });
    await writeFile(join(runsDir, 'refuse-list.json'), JSON.stringify({ issues: { R: { reason: 'old', refusedAt: '2026-12-17T19:00:00.000Z' } } }));
    const deps = shiftDeps({ a: [{ key: 'R' }, { key: 'I' }], b: [] });
    await runShift({ config, shiftId: 'retry-flag', deps: { ...deps, git: fakeGit(), isPidAlive: () => false, runDrill: async () => ({ passed: true }) }, options: { stagingScan: false, drill: 'off', maxFixes: 1, retryRefused: true } });
    assert.deepEqual(deps.tried, ['R']);
  } finally {
    await rm(runsDir, { recursive: true, force: true });
  }
});
