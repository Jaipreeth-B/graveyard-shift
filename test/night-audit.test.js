import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { world, bad, ok, g } from './fixtures/night-harness.js';
import { collectFacts } from '../src/report/facts.js';
import { factCheck } from '../src/report/fact-check.js';
import { renderReport } from '../src/report/render.js';
import { openCrewMemory } from '../src/crew/memory.js';

const limitText = "You've hit your usage limit. It'll reset at 5:00 PM.";
const recovery = { outcome: { status: 'incomplete', reason: 'recovery_exhausted' }, error: 'provider stream failed: connection reset by peer' };

test('night audit a: provider limit stops with original text and one call', async () => {
  const w = world(['a']); try {
    w.runners.a = () => bad({ outcome: { status: 'failed', reason: limitText } }, limitText);
    const out = await w.runShift({ config: { ...w.config, maxFixes: 1 }, deps: w.deps, shiftId: 'limit', options: { ...w.opts, maxFixes: 1 } });
    assert.match(out.stopReason, /^no model available/); assert.match(out.stopReason, /usage limit/); assert.equal(w.calls.length, 1);
  } finally { w.cleanup(); }
});

test('night audit b: recovery detail is logged and retry really calls Tirion', async () => {
  const w = world(['a']); try {
    let n = 0; w.runners.a = () => (++n === 1 ? bad(recovery) : ok(w.targets.a.dir));
    const out = await w.runShift({ config: { ...w.config, maxFixes: 1 }, deps: w.deps, shiftId: 'detail', options: { ...w.opts, maxFixes: 1 } });
    const log = readFileSync(join(w.runsDir, 'detail', 'fix-01', 'log.jsonl'), 'utf8');
    assert.match(log, /connection reset by peer/); assert.equal(w.calls.length, 2); const ledger = JSON.parse(readFileSync(join(w.runsDir, 'detail', 'shift.json'), 'utf8')); assert.equal(ledger.fixes[0].outcome, 'proven');
  } finally { w.cleanup(); }
});

test('night audit c: failed runs cannot exceed call cap', async () => {
  const w = world(['a', 'b', 'c'], { env: { MAX_TIRION_CALLS: '3' } }); try {
    for (const n of ['a', 'b', 'c']) w.runners[n] = () => bad({ outcome: { status: 'failed', reason: 'workspace failure' } });
    const out = await w.runShift({ config: { ...w.config, maxTirionCalls: 3, maxFixes: 6 }, deps: w.deps, shiftId: 'caps', options: w.opts });
    const ledger = JSON.parse(readFileSync(join(w.runsDir, 'caps', 'shift.json'), 'utf8'));
    assert.equal(w.calls.length, 3); assert.equal(ledger.tirionCalls, 3); assert.equal(ledger.spendUsd, .03); assert.equal(out.stopReason, 'Tirion call cap reached');
    const w2 = world(['a', 'b', 'c']);
    try {
      let aCalls = 0; w2.runners.a = () => (++aCalls <= 2 ? bad({ outcome: { status: 'failed', reason: 'workspace failure' } }) : ok(w2.targets.a.dir));
      await w2.runShift({ config: { ...w2.config, maxTirionCalls: 3, maxFixes: 3 }, deps: w2.deps, shiftId: 'caps-retry', options: { ...w2.opts, maxFixes: 3 } });
      assert.deepEqual(w2.calls.slice(0, 2).map((x) => x.split(':')[0]), ['a', 'a']);
    } finally { w2.cleanup(); }
  } finally { w.cleanup(); }
});

test('night audit d: production drill receives the wrapped Surgeon even without deps.surgeon', async () => {
  const w = world(['a']); try {
    let seen; const deps = { ...w.deps }; delete deps.surgeon;
    deps.runDrill = async ({ deps: drillDeps }) => { seen = drillDeps.surgeon; return { passed: false, setupError: 'stop' }; };
    await w.runShift({ config: w.config, deps, shiftId: 'drill', options: { ...w.opts, drill: 'full' } });
    assert.equal(typeof seen, 'function');
  } finally { w.cleanup(); }
});

test('night audit e: no-model fix is a crew error and facts agree on tried counts', async () => {
  const w = world(['a']); try {
    let n = 0; w.runners.a = () => (++n === 1 ? ok(w.targets.a.dir) : bad({ outcome: { status: 'failed', reason: 'usage limit reached' } }, 'usage limit reached'));
    await w.runShift({ config: { ...w.config, maxFixes: 2 }, deps: w.deps, shiftId: 'facts', options: { ...w.opts, maxFixes: 2 } });
    const dir = join(w.runsDir, 'facts'); const facts = await collectFacts(dir); const check = await factCheck(renderReport(facts), dir, { config: w.config });
    assert.equal(facts.counts.tried, 2); assert.equal(check.mismatches.some((m) => /tried|crewErrorRetries/.test(m.fact)), false);
    assert.equal(facts.fixes[1].outcome, 'crew_error'); assert.notEqual(facts.fixes[1].outcome, 'refused');
    const ledger = JSON.parse(readFileSync(join(dir, 'shift.json'), 'utf8'));
    const refusePath = join(w.runsDir, 'refuse-list.json');
    const refuseList = existsSync(refusePath) ? JSON.parse(readFileSync(refusePath, 'utf8')) : { issues: {} };
    assert.equal(Object.hasOwn(refuseList.issues ?? {}, ledger.fixes[1].issueKey), false);
  } finally { w.cleanup(); }
});

test('night audit f: terminal broken target rotates to healthy b and c', async () => {
  const w = world(['a', 'b', 'c']); try {
    w.runners.a = () => bad({ outcome: { status: 'failed', reason: 'broken target' } });
    const out = await w.runShift({ config: { ...w.config, maxFixes: 6 }, deps: w.deps, shiftId: 'rotate', options: { ...w.opts, maxFixes: 6 } });
    const facts = await collectFacts(join(w.runsDir, 'rotate'));
    assert.equal(out.stopReason, 'max fixes reached'); assert.ok(facts.targets.find((t) => t.name === 'b').proven); assert.ok(facts.targets.find((t) => t.name === 'c').proven);
  } finally { w.cleanup(); }
});

test('night audit g: receipt retries preserve proven status and avoid duplicate comments', async () => {
  const w = world(['a']); try {
    let failures = 0; w.sonar.addComment = async () => { failures++; throw new Error('HTTP 503'); };
    w.runners.a = () => ok(w.targets.a.dir);
    await w.runShift({ config: { ...w.config, maxFixes: 1, receiptRetryDelayMs: 0 }, deps: w.deps, shiftId: 'receipt', options: { ...w.opts, maxFixes: 1 } });
    const state = JSON.parse(readFileSync(join(w.runsDir, 'receipt', 'fix-01', 'state.json'), 'utf8'));
    assert.equal(state.steps.prover_land.outcome, 'proven'); assert.equal(state.steps.prover_land.receipt.written, false); assert.equal(failures, 3);
    const w2 = world(['a']); try {
      let comments = 0; let tags = 0; w2.sonar.addComment = async () => { comments++; }; w2.sonar.setTags = async () => { if (++tags === 1) throw new Error('HTTP 503'); };
      w2.runners.a = () => ok(w2.targets.a.dir);
      await w2.runShift({ config: { ...w2.config, maxFixes: 1, receiptRetryDelayMs: 0 }, deps: w2.deps, shiftId: 'receipt-tags', options: { ...w2.opts, maxFixes: 1 } });
      const state2 = JSON.parse(readFileSync(join(w2.runsDir, 'receipt-tags', 'fix-01', 'state.json'), 'utf8'));
      assert.equal(state2.steps.prover_land.outcome, 'proven'); assert.notEqual(state2.steps.prover_land.receipt?.written, false); assert.equal(comments, 1);
    } finally { w2.cleanup(); }
  } finally { w.cleanup(); }
});

test('night audit h: rejected pushes preserve proven commits for retry', async () => {
  const makeHook = (bare, rejects) => { const hook = join(bare, 'hooks', 'pre-receive'); writeFileSync(hook, `#!/bin/sh\nf=\"$0.count\"\nn=0\n[ -f \"$f\" ] && n=$(cat \"$f\")\nn=$((n+1)); echo $n > \"$f\"\n[ $n -le ${rejects} ] && exit 1\nexit 0\n`); chmodSync(hook, 0o755); };
  const w = world(['a']); try {
    w.runners.a = () => ok(w.targets.a.dir); makeHook(w.targets.a.bare, 1);
    await w.runShift({ config: { ...w.config, pushStaging: true, maxFixes: 1, receiptRetryDelayMs: 0 }, deps: w.deps, shiftId: 'push-once', options: { ...w.opts, maxFixes: 1 } });
    const l1 = JSON.parse(readFileSync(join(w.runsDir, 'push-once', 'shift.json'), 'utf8'));
    assert.equal(l1.fixes[0].outcome, 'proven'); assert.equal(Number(g(w.targets.a.bare, 'rev-list', '--count', 'master..refs/heads/night-shift/staging')), 1); assert.equal(w.sonar.comments.length, 1);
  } finally { w.cleanup(); }
  const w2 = world(['a']); try {
    w2.runners.a = () => ok(w2.targets.a.dir); makeHook(w2.targets.a.bare, 2);
    await w2.runShift({ config: { ...w2.config, pushStaging: true, maxFixes: 2, receiptRetryDelayMs: 0 }, deps: w2.deps, shiftId: 'push-twice', options: { ...w2.opts, maxFixes: 2 } });
    const l2 = JSON.parse(readFileSync(join(w2.runsDir, 'push-twice', 'shift.json'), 'utf8')); const refuse = join(w2.runsDir, 'refuse-list.json');
    const refuseList = existsSync(refuse) ? JSON.parse(readFileSync(refuse, 'utf8')) : { issues: {} };
    assert.equal(l2.fixes[0].outcome, 'crew_error'); assert.equal(Object.hasOwn(refuseList.issues ?? {}, l2.fixes[0].issueKey), false); assert.equal(l2.fixes[1].outcome, 'proven');
    assert.equal(Number(g(w2.targets.a.bare, 'rev-list', '--count', 'master..refs/heads/night-shift/staging')), 1); assert.match(g(w2.targets.a.dir, 'show', '--format=', '--name-only', 'night-shift/staging'), /src\/f2\.js/);
  } finally { w2.cleanup(); }
});

test('night audit i: two real shifts share memory with real shift identity', async () => {
  const w = world(['a'], { env: { MAX_FIXES: '1' } }); try {
    await w.runShift({ config: { ...w.config, maxFixes: 1 }, deps: w.deps, shiftId: 'memory-1', options: { ...w.opts, maxFixes: 1 } });
    await w.runShift({ config: { ...w.config, maxFixes: 1 }, deps: w.deps, shiftId: 'memory-2', options: { ...w.opts, maxFixes: 1 } });
    const shared = join(w.runsDir, 'crew-memory', 'records.json'); const records = (await openCrewMemory({ config: { memoryRunsDir: w.runsDir } })).getAllRecords();
    assert.equal(readdirSync(join(w.runsDir, 'memory-1')).includes('crew-memory'), false);
    assert.equal(readdirSync(join(w.runsDir, 'memory-2')).includes('crew-memory'), false);
    assert.ok(records.length > 0); assert.ok(records.every((r) => r.metadata.shiftId !== 'unknown-shift'));
    assert.match(readFileSync(join(w.runsDir, 'memory-2', 'fix-01', 'log.jsonl'), 'utf8'), /scout\.memory/);
  } finally { w.cleanup(); }
});

test('night audit j: every staging scan receives the configured timeout', async () => {
  const w = world(['a'], { env: { COMMAND_TIMEOUT_MS: '77' } }); try {
    const scans = []; const deps = { ...w.deps, scan: async (opts) => { scans.push(opts); return w.scan(opts); } };
    await w.runShift({ config: { ...w.config, commandTimeoutMs: 77, stagingScan: true, maxFixes: 1 }, deps, shiftId: 'scans', options: { ...w.opts, stagingScan: true } });
    assert.ok(scans.length > 0); assert.ok(scans.every((s) => s.timeoutMs === 77));
  } finally { w.cleanup(); }
});
