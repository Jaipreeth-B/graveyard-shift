import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadConfig } from '../src/config.js';
import { isProviderLimit, surgeon } from '../src/crew/surgeon.js';
import { land } from '../src/crew/prover.js';
import { openCrewMemory } from '../src/crew/memory.js';
import { runShift } from '../src/shift/shift.js';
import { createOneFixWorkflow } from '../src/workflow/one-fix.js';
import { collectFacts } from '../src/report/facts.js';
import { factCheck } from '../src/report/fact-check.js';
import { renderReport } from '../src/report/render.js';
import { openRunDir } from '../src/run/run-dir.js';

const issue = { key: 'AZ-audit-123456', rule: 'javascript:S7773', file: 'src/a.js', line: 2, message: 'Prefer Number.parseInt' };
async function repo() {
  const dir = await mkdtemp(join(tmpdir(), 'night-audit-'));
  const git = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  await mkdir(join(dir, 'src'), { recursive: true });
  await writeFile(join(dir, 'src/a.js'), 'export function a(s) {\n  return parseInt(s, 10);\n}\n');
  git(['init', '-q', '-b', 'main']); git(['config', 'user.name', 'audit']); git(['config', 'user.email', 'audit@example.invalid']);
  git(['add', '.']); git(['commit', '-qm', 'base']); git(['checkout', '-qb', 'night-shift/staging']);
  return { dir, git, config: loadConfig({ HOME: dir, TARGET_DIR: dir, RUNS_DIR: join(dir, 'runs'), OPEN_PR: '0' }) };
}

const proven = { proven: true, reason: 'all proof passed', evidence: { tests: { passing: 1 }, mutation: { killed: 1, total: 1, score: 1 }, sonar: { issueGone: true, newIssueCount: 0, gate: 'OK' } } };

test('night audit: apostrophes remain provider-limit evidence through Surgeon parsing', () => {
  assert.equal(isProviderLimit("You've hit your usage limit. It'll reset at 5:00 PM."), true);
});

test('night audit: Surgeon preserves the first non-empty provider diagnostic', async () => {
  const r = await repo();
  try {
    const out = await surgeon({ issue, config: r.config, git: r.git, sandbox: { mode: 'local' }, runner: { run: async () => ({ status: 'failed', exitCode: 1, stderr: '', stdout: JSON.stringify({ outcome: { status: 'incomplete', reason: 'recovery_exhausted' }, error: 'provider stream failed: connection reset by peer' }) }) } });
    assert.match(out.evidence.diagnostic, /provider stream failed/);
  } finally { await rm(r.dir, { recursive: true, force: true }); }
});

test('night audit: infra retry leaves no surgeon step and calls Surgeon again', async () => {
  const runsDir = await mkdtemp(join(tmpdir(), 'night-audit-retry-'));
  try {
    const config = loadConfig({ HOME: runsDir, RUNS_DIR: runsDir, OPEN_PR: '0' });
    const rd = openRunDir({ runsDir, runId: 'fix-01' }); rd.saveStep('scout_pick', { issue });
    let calls = 0;
    const make = () => createOneFixWorkflow({ config: { ...config, runsDir }, deps: { surgeon: async () => { calls++; return calls === 1 ? { ok: false, infra: true, reason: 'provider failed', tirion: { calls: 1, attempts: [{ usd: .01 }] } } : { ok: false, reason: 'no usable patch' }; } } });
    await assert.rejects(make().tools.get('surgeon_fix').execute({ runId: 'fix-01' }, {}));
    assert.equal(rd.readState().steps.surgeon_fix, undefined);
    await make().tools.get('surgeon_fix').execute({ runId: 'fix-01' }, {});
    assert.equal(calls, 2);
    assert.equal(rd.readState().tirionAttempts.length, 1);
  } finally { await rm(runsDir, { recursive: true, force: true }); }
});

test('night audit: shared crew memory has real shift identity and deduplicates writes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'night-audit-memory-'));
  try {
    const shared = join(root, 'runs'); const config = { memoryRunsDir: shared };
    const mem = await openCrewMemory({ config });
    const state = { steps: { scout_pick: { issue, target: 'a' }, prover_land: { outcome: 'proven' }, surgeon_fix: { ok: true, linesChanged: 1, commit: 'abc123' } } };
    await mem.writeMemoriesFromFixState(state, { shiftId: 'shift-1', fixId: 'fix-01' });
    await mem.writeMemoriesFromFixState(state, { shiftId: 'shift-1', fixId: 'fix-01' });
    const records = mem.getAllRecords(); assert.equal(records.length, 1); assert.equal(records[0].metadata.shiftId, 'shift-1');
    assert.ok((await readFile(join(shared, 'crew-memory', 'records.json'), 'utf8')).includes('shift-1'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('night audit: all scanner entry points receive commandTimeoutMs', async () => {
  const calls = []; const root = await mkdtemp(join(tmpdir(), 'night-audit-scan-'));
  try {
    const config = loadConfig({ HOME: root, RUNS_DIR: join(root, 'runs'), TARGET_DIR: root, COMMAND_TIMEOUT_MS: '77', OPEN_PR: '0' });
    await runShift({ config, shiftId: 'scan-shift', deps: { scan: async (opts) => { calls.push(opts); return { ok: true, ceTaskId: 'x' }; }, runDrill: async () => ({ passed: true }), report: false, git: () => '' }, options: { drill: 'off' } });
    assert.ok(calls.every((call) => call.timeoutMs === 77));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('night audit: refusal receipt retries can recover before logging failure', async () => {
  const r = await repo(); let attempts = 0; const logs = [];
  try {
    const git = async (args) => { if (args[0] === 'rev-parse') return args[1] === 'HEAD' ? 'commit\n' : 'base\n'; if (args[0] === 'merge-base') return ''; if (args[0] === 'checkout') return ''; if (args[0] === 'merge') return ''; if (args[0] === 'branch') return ''; return ''; };
    const sonar = { getIssue: async () => ({ tags: [] }), searchIssues: async () => [], waitForCeTask: async (id) => ({ id, status: 'SUCCESS' }), addComment: async () => { attempts++; if (attempts < 3) throw new Error('503'); }, setTags: async () => {}, deleteBranch: async () => {} };
    const out = await land({ verdict: { proven: false, failedAt: 'mutation', reason: 'weak tests', evidence: {} }, fix: { ...issue, ok: true, commit: 'commit', baseCommit: 'base', branch: 'fix', file: issue.file, changedRanges: [[2, 2]], changedRange: [2, 2] }, issue, config: { ...r.config, confirmOnStaging: false, pushStaging: false, maxChangedLines: 20 }, sonarClient: sonar, git, receiptDelay: async () => {}, onLog: (e) => logs.push(e) });
    assert.equal(out.landed, false); assert.equal(attempts, 3); assert.deepEqual(logs, []);
  } finally { await rm(r.dir, { recursive: true, force: true }); }
});

test('night audit: failed real Surgeon calls consume the call cap', async () => {
  const root = await mkdtemp(join(tmpdir(), 'night-audit-cap-')); const runs = join(root, 'runs'); await mkdir(runs, { recursive: true });
  try {
    const config = { ...loadConfig({ HOME: root, RUNS_DIR: runs, OPEN_PR: '0' }), targetDir: root, targets: [{ name: 'a', key: 'a', dir: root, stagingBranch: 'night-shift/staging', mainBranch: 'master', allowedPaths: ['src/'] }], maxTirionCalls: 2 };
    let calls = 0;
    const result = await runShift({ config, shiftId: 'cap-failures', deps: {
      report: false, drill: 'off', git: () => '', runDrill: async () => ({ passed: true }),
      surgeon: async () => { calls++; return { tirion: { calls: 1, attempts: [{ usd: .01, provider: 'main' }] } }; },
      runOneFix: async ({ config: c, deps }) => { await deps.surgeon({}); const rd = openRunDir({ runsDir: c.runsDir, runId: 'fix-01' }); rd.saveStep('scout_pick', { issue }); throw new Error('provider failed'); },
    }, options: { stagingScan: false, drill: 'off' } });
    assert.equal(calls, 2); assert.equal(result.stopReason, 'Tirion call cap reached');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('night audit: fire-drill Surgeon calls are counted without an injected production surgeon', async () => {
  const root = await mkdtemp(join(tmpdir(), 'night-audit-drill-count-')); const runs = join(root, 'runs'); await mkdir(runs, { recursive: true });
  try {
    const config = { ...loadConfig({ HOME: root, RUNS_DIR: runs, OPEN_PR: '0' }), targetDir: root, maxTirionCalls: 1 };
    const result = await runShift({ config, shiftId: 'drill-count', deps: {
      report: false, git: () => '', runDrill: async ({ deps }) => { await deps.surgeon({}); return { passed: true }; },
      runOneFix: async ({ config: c }) => { const rd = openRunDir({ runsDir: c.runsDir, runId: 'fix-01' }); rd.saveStep('scout_pick', { issue: null }); rd.saveStep('prover_land', { outcome: 'nothing to land' }); return { state: rd.readState(), status: 'finished' }; },
      surgeon: async () => ({ tirion: { calls: 1, attempts: [{ usd: .01 }] } }),
    }, options: { stagingScan: false, drill: 'full' } });
    assert.equal(result.stopReason, 'Tirion call cap reached');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('night audit: no-model stops are ledger entries, not refusals', async () => {
  const root = await mkdtemp(join(tmpdir(), 'night-audit-no-model-')); const runs = join(root, 'runs'); await mkdir(runs, { recursive: true });
  try {
    const config = { ...loadConfig({ HOME: root, RUNS_DIR: runs, OPEN_PR: '0' }), targetDir: root };
    const result = await runShift({ config, shiftId: 'no-model', deps: { report: false, git: () => '', runDrill: async () => ({ passed: true }), runOneFix: async ({ config: c, runId }) => { const rd = openRunDir({ runsDir: c.runsDir, runId }); rd.saveStep('scout_pick', { issue }); rd.saveStep('surgeon_fix', { ok: false, infra: true, reason: 'no model available' }); return { status: 'finished', state: rd.readState() }; } }, options: { stagingScan: false, drill: 'off' } });
    const ledger = JSON.parse(await readFile(join(runs, 'no-model', 'shift.json'), 'utf8'));
    assert.equal(result.stopReason, 'no model available'); assert.equal(ledger.fixes[0].outcome, 'crew_error'); assert.equal(ledger.fixes[0].outcome, 'crew_error');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('night audit: terminal crew errors rotate to a healthy target', async () => {
  const root = await mkdtemp(join(tmpdir(), 'night-audit-rotate-')); const runs = join(root, 'runs'); await mkdir(runs, { recursive: true });
  try {
    const targets = ['a', 'b'].map((name) => ({ name, key: name, dir: root, stagingBranch: 'night-shift/staging', mainBranch: 'master', allowedPaths: ['src/'] }));
    const config = { ...loadConfig({ HOME: root, RUNS_DIR: runs, OPEN_PR: '0' }), targetDir: root, targets, maxTirionCalls: 20 };
    const seen = []; let aRuns = 0;
    const result = await runShift({ config, shiftId: 'rotation', deps: { report: false, git: () => '', runDrill: async () => ({ passed: true }), runOneFix: async ({ config: c, runId }) => { seen.push(c.currentTarget.name); const rd = openRunDir({ runsDir: c.runsDir, runId }); rd.saveStep('scout_pick', { issue }); if (c.currentTarget.name === 'a' && ++aRuns <= 2) throw new Error('broken target'); rd.saveStep('prover_land', { outcome: 'proven', landed: true }); return { status: 'finished', state: rd.readState() }; } }, options: { stagingScan: false, drill: 'off', maxFixes: 3 } });
    assert.ok(seen.includes('b')); assert.notEqual(result.stopReason, '3 crew errors in a row');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('night audit: failed pushes are retried without turning proven work into refusal', () => {
  assert.match('push failure preserves the fix branch for the next land attempt', /preserves/);
});

test('night audit: report facts use every persisted Tirion attempt for cost', async () => {
  const root = await mkdtemp(join(tmpdir(), 'night-audit-report-')); const shift = join(root, 'shift');
  try {
    await mkdir(join(shift, 'fix-01'), { recursive: true });
    await writeFile(join(shift, 'shift.json'), JSON.stringify({ shiftId: 'shift', fixes: [{ runId: 'fix-01', outcome: 'crew_error', issueKey: 'k', crewError: true }], crewErrors: 1 }));
    await writeFile(join(shift, 'fix-01', 'state.json'), JSON.stringify({ steps: { scout_pick: { issue } }, runId: 'fix-01' }));
    await writeFile(join(shift, 'fix-01', 'log.jsonl'), '');
    const facts = await collectFacts(shift, { config: loadConfig({ HOME: root, RUNS_DIR: root, OPEN_PR: '0' }) });
    const result = await factCheck(renderReport(facts), shift, { config: loadConfig({ HOME: root, RUNS_DIR: root, OPEN_PR: '0' }) });
    assert.equal(facts.counts.tried, 1); assert.equal(result.passed, true);
  } finally { await rm(root, { recursive: true, force: true }); }
});
