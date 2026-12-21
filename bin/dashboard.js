#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertRunId } from '../src/run/run-dir.js';
import { nightlyMetrics, morningReviewWindows, receiptForExperiment } from '../src/offline/evidence.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const display = (value, fallback = 'not recorded') => value == null || value === '' ? fallback : escapeHtml(value);
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const number = (value) => value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const formatNumber = (value) => number(value) == null ? 'not recorded' : number(value).toLocaleString('en-US');

function loadState(root, runsDir, shiftId, runId) {
  if (!runId) return null;
  const path = join(runsDir, shiftId, runId, 'state.json');
  return existsSync(path) ? readJson(path) : null;
}

function enrichFix(root, runsDir, shiftId, fix) {
  const state = loadState(root, runsDir, shiftId, fix.runId);
  const proof = state?.steps?.prover_prove;
  const evidence = proof?.evidence;
  return {
    ...fix,
    state,
    testsPassing: evidence?.tests?.passing ?? fix.testsPassing,
    mutation: evidence?.mutation ?? fix.mutation,
    sonar: evidence?.sonar ?? fix.sonar,
  };
}

function statusFor(fix) {
  if (fix.crewError || fix.failedAt === 'crew_error' || fix.outcome === 'crew_error') return 'Execution failure';
  return fix.outcome === 'proven' ? 'Staged for review' : 'Held for verification';
}

function targetsFor(facts) {
  if (Array.isArray(facts.targets) && facts.targets.length) return facts.targets;
  const grouped = new Map();
  for (const fix of facts.fixes ?? []) {
    const name = fix.target ?? 'unknown target';
    const current = grouped.get(name) ?? { name, tried: 0, proven: 0, refused: 0, crewErrors: 0 };
    current.tried += 1;
    if (fix.outcome === 'proven') current.proven += 1;
    else if (fix.crewError || fix.outcome === 'crew_error') current.crewErrors += 1;
    else current.refused += 1;
    grouped.set(name, current);
  }
  return [...grouped.values()];
}

const RECOVERY_MODES = ['issue-selection', 'after-surgeon', 'during-mutation', 'after-sonar', 'after-push', 'after-receipt'];

function recoveryLab(root) {
  return RECOVERY_MODES.map((mode) => {
    const path = join(root, 'runs', 'replay-evidence', mode, 'receipt.json');
    if (!existsSync(path)) return { mode, status: 'unsupported', reason: 'no executed receipt' };
    try {
      const receipt = readJson(path);
      const verified = receipt.successfulLanding === true && receipt.killObserved === true && receipt.recoveryDrillOk === true;
      return { mode, status: verified ? 'verified' : 'unverified', reason: verified ? 'interrupted run recovered and landed once' : 'receipt is incomplete or failed', evidence: `runs/replay-evidence/${mode}/receipt.json` };
    } catch { return { mode, status: 'unknown', reason: 'receipt is unreadable' }; }
  });
}

function recommendation(fix) {
  if (fix.failedAt === 'tests') return 'Repair the failing tests, then rerun proof.';
  if (fix.failedAt === 'mutation') return 'Strengthen coverage for the changed behavior, then rerun proof.';
  if (fix.failedAt === 'sonar') return 'Resolve the recorded Sonar issue, then rerun proof.';
  return 'Review the recorded refusal and rerun the complete proof.';
}

function card(fix, shiftId) {
  const file = fix.changedFile ?? fix.issue?.file ?? 'unknown file';
  const mutation = fix.mutation?.killed != null && fix.mutation?.total != null
    ? `${fix.mutation.killed}/${fix.mutation.total}` : null;
  const changedLine = fix.mutation?.changedLine;
  const directScore = changedLine?.total == null || changedLine?.killed == null
    ? null
    : Number(changedLine.total) === 0 ? 'No direct mutants' : `${changedLine.killed}/${changedLine.total}`;
  const testKills = fix.mutation?.testKills;
  const timeouts = fix.mutation?.timeouts;
  const finalGate = fix.sonar?.gate;
  const branchGate = fix.sonar?.branchScan?.gate;
  const gateLabel = finalGate != null && finalGate !== '' ? 'final gate' : branchGate != null && branchGate !== '' ? 'branch gate' : 'gate';
  const gate = finalGate != null && finalGate !== '' ? finalGate : branchGate;
  const search = [fix.runId, fix.target, file, fix.reason, fix.failedAt, statusFor(fix)].filter(Boolean).join(' ');
  const stateHref = `${encodeURIComponent(fix.runId ?? '')}/state.json`;
  return `<article class="proof-card" data-search="${escapeHtml(search)}"><div class="card-top"><strong>${display(fix.runId)}</strong><span class="badge ${statusFor(fix) === 'Staged for review' ? 'good' : statusFor(fix) === 'Execution failure' ? 'bad' : 'hold'}">${display(statusFor(fix))}</span></div><h3>${display(file)}</h3><p>${display(fix.reason, 'No reason recorded.')}</p><dl><div><dt>target</dt><dd>${display(fix.target)}</dd></div><div><dt>tests passing</dt><dd>${formatNumber(fix.testsPassing)}</dd></div><div><dt>mutation</dt><dd>${display(mutation)}</dd></div><div><dt>direct score</dt><dd>${display(directScore)}</dd></div><div><dt>test kills</dt><dd>${formatNumber(testKills)}</dd></div><div><dt>timeouts</dt><dd>${formatNumber(timeouts)}</dd></div><div><dt>${gateLabel}</dt><dd>${display(gate)}</dd></div><div><dt>saved state</dt><dd><a href="${stateHref}">open state</a></dd></div></dl></article>`;
}

function actionGroups(fixes) {
  const groups = new Map();
  for (const fix of fixes.filter((item) => statusFor(item) !== 'Staged for review' && statusFor(item) !== 'Execution failure')) {
    const key = [fix.target ?? 'unknown target', fix.changedFile ?? fix.issue?.file ?? 'unknown file', fix.reason ?? 'proof refused'].join('\u0000');
    const group = groups.get(key) ?? { target: fix.target, file: fix.changedFile ?? fix.issue?.file, reason: fix.reason, ids: [] };
    group.ids.push(fix.runId ?? `fix-${fix.n ?? '?'}`);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => `<article class="action"><strong>${display(group.target)} · ${display(group.file)}</strong><p>${display(group.reason)}</p><p><b>Action:</b> ${display(recommendation({ failedAt: group.reason?.includes('mutation') ? 'mutation' : null }))}</p><p class="ids"><b>IDs:</b> ${group.ids.map(escapeHtml).join(', ')}</p></article>`).join('');
}

function targetBars(targets) {
  return targets.map((target) => {
    const tried = number(target.tried) ?? ((number(target.proven) ?? 0) + (number(target.refused) ?? 0) + (number(target.crewErrors) ?? 0));
    const proven = number(target.proven) ?? 0;
    const refused = number(target.refused) ?? 0;
    const errors = number(target.crewErrors) ?? 0;
    const total = tried || proven + refused + errors;
    const width = (value) => total ? `${Math.max(0, value) / total * 100}%` : '0%';
    const suffix = errors ? ` · ${formatNumber(errors)} execution failure${errors === 1 ? '' : 's'}` : '';
    return `<div class="target"><b>${display(target.name)}</b><div class="track"><i style="width:${width(proven)}"></i><i style="width:${width(refused)}"></i><i style="width:${width(errors)}"></i></div><small>${formatNumber(proven)} staged · ${formatNumber(refused)} held${suffix}</small></div>`;
  }).join('');
}

export function generateDashboard({ shiftId, root = ROOT, runsDir = join(root, 'runs') } = {}) {
  const id = assertRunId(shiftId);
  const reportPath = join(runsDir, id, 'report-facts.json');
  if (!existsSync(reportPath)) throw new Error(`Report facts not found for run ${id}`);
  const report = readJson(reportPath);
  const facts = report.facts ?? report;
  const counts = facts.counts ?? {};
  const fixes = (facts.fixes ?? []).map((fix) => enrichFix(root, runsDir, id, fix));
  const targets = targetsFor(facts);
  const metrics = nightlyMetrics(facts);
  const review = morningReviewWindows(facts.fixes ?? []);
  const recovery = recoveryLab(root);
  const receipt = receiptForExperiment({ command: `node bin/dashboard.js ${id}`, evidence: { metrics, review }, policy: facts.policy ?? {}, provenance: { facts: `runs/${id}/report-facts.json`, state: `runs/${id}/fix-*/state.json` }, rawPointers: (facts.fixes ?? []).map((fix) => `runs/${id}/${fix.runId}/state.json`), historicalLimitations: ['dashboard receipt validates saved local facts only; it does not recreate SonarQube or mutation runs'] });
  const receiptHref = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(receipt, null, 2))}`;
  const hours = number(facts.wallClockHours);
  const wall = hours == null ? 'not recorded' : (() => {
    const minutes = Math.round(hours * 60);
    return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
  })();
  const cards = fixes.map((fix) => card(fix, id)).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Graveyard Shift · ${display(id)}</title>
<style>:root{color-scheme:dark;--navy:#071522;--panel:#102b39;--ink:#e9f5f3;--muted:#9bb7b9;--mint:#45d1c0;--amber:#f5b942;--line:#214553;--red:#ff8a73}*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse 65% 650px at 80% 0,#133f4b,transparent),var(--navy);color:var(--ink);font:1rem/1.55 system-ui,sans-serif}main{max-width:1160px;margin:auto;padding:28px clamp(16px,4vw,48px)}header,section{padding:2rem 0;border-bottom:1px solid var(--line)}h1{font-size:clamp(2.5rem,7vw,5rem);line-height:1.05;margin:.3rem 0}h2{font-size:clamp(1.5rem,4vw,2.3rem)}.kicker,dt{color:var(--amber);font-weight:800;text-transform:uppercase;letter-spacing:.08em}.lede,small,p{color:var(--muted)}.moon{float:right;font-size:5rem;color:#fff0bf}.stats,.proof-grid,.actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.85rem;margin:1.2rem 0}.card,.proof-card,.action{background:linear-gradient(145deg,var(--panel),#0a202d);border:1px solid var(--line);padding:1rem;border-radius:.8rem;box-shadow:0 8px 24px #0003}.number{display:block;font-size:2rem;color:var(--mint);font-weight:700}.label{color:var(--muted)}.target{display:grid;grid-template-columns:140px 1fr minmax(170px,auto);align-items:center;gap:1rem;margin:1rem 0}.track{display:flex;height:10px;background:#26343a;border-radius:10px;overflow:hidden}.track i:first-child{background:var(--mint)}.track i:nth-child(2){background:var(--amber)}.track i:nth-child(3){background:var(--red)}a{color:var(--mint);font-weight:700}.toolbar{display:flex;gap:.8rem;margin:1rem 0}.toolbar input{flex:1;background:#071923;border:1px solid var(--line);border-radius:.5rem;color:var(--ink);padding:.75rem}.card-top{display:flex;justify-content:space-between;gap:.5rem;align-items:center}.badge{border-radius:99px;padding:.2rem .6rem;font-size:.8rem;font-weight:800}.good{color:#071522;background:var(--mint)}.hold{color:#251b08;background:var(--amber)}.bad{color:#fff;background:var(--red)}h3{color:var(--mint);overflow-wrap:anywhere}.proof-card p,.action p{overflow-wrap:anywhere}.proof-card dl{margin-top:1rem}.proof-card dl>div{display:flex;justify-content:space-between;gap:.5rem;border-top:1px solid #214553;padding:.35rem 0}.proof-card dd{margin:0;font-weight:700;text-align:right;overflow-wrap:anywhere}.proof-card[hidden]{display:none}.ids{overflow-wrap:anywhere}@media(min-width:721px){.stats{grid-template-columns:repeat(5,minmax(0,1fr))}}@media(max-width:720px){.moon{display:none}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.target{grid-template-columns:1fr auto}.target .track{grid-column:1/-1;grid-row:2}.target small{font-size:.75rem}.toolbar{flex-wrap:wrap}}</style></head><body><main>
<header><span class="moon" aria-hidden="true">☾</span><div class="kicker">Dynamic judge dashboard</div><h1>Graveyard Shift</h1><p class="lede">Read-only proof receipts for <strong>${display(id)}</strong>. Every displayed value comes from report facts or saved state.</p><p><a download="${escapeHtml(id)}-receipt.json" href="${receiptHref}">Download saved evidence receipt (verify with offline-evidence CLI)</a></p></header>
<section aria-labelledby="summary"><h2 id="summary">The night in one glance</h2><div class="stats"><div class="card"><span class="number">${display(wall)}</span><span class="label">elapsed wall clock</span></div><div class="card"><span class="number">${formatNumber(counts.tried)}</span><span class="label">attempts</span></div><div class="card"><span class="number">${formatNumber(counts.proven)}</span><span class="label">staged for review</span></div><div class="card"><span class="number">${formatNumber(counts.refused)}</span><span class="label">held for verification</span></div><div class="card"><span class="number">${formatNumber(counts.crewErrorFixes)}</span><span class="label">execution failures</span></div></div>${targetBars(targets)}</section>
<section aria-labelledby="proofs"><h2 id="proofs">Proof cards</h2><div class="toolbar"><input id="proof-search" type="search" placeholder="Search run, target, file or reason" oninput="filterProofs(this.value)" aria-label="Search proof cards"></div><div class="proof-grid">${cards}</div></section>
<section aria-labelledby="recovery"><h2 id="recovery">Recovery lab</h2><p>Only executed isolated replay receipts are verified; absent experiments remain unsupported.</p><ul>${recovery.map((item) => `<li><b>${display(item.mode)}</b>: <span class="badge ${item.status === 'verified' ? 'good' : item.status === 'unsupported' ? 'hold' : 'bad'}">${display(item.status)}</span> — ${display(item.reason)}${item.evidence ? ` · <a href="${escapeHtml(item.evidence)}">download evidence</a>` : ''}</li>`).join('')}</ul></section><section aria-labelledby="actions"><h2 id="actions">Grouped actions</h2><div class="actions">${actionGroups(fixes) || '<p>No recorded refusal actions.</p>'}</div></section>
<section aria-labelledby="diagnostics"><h2 id="diagnostics">Diagnostics</h2><ul>${fixes.filter((fix) => statusFor(fix) === 'Execution failure').map((fix) => `<li>${display(fix.runId)}: ${display(fix.reason, 'execution failure recorded')}</li>`).join('') || '<li>No execution failures recorded.</li>'}</ul><h3>Precisely defined nightly metrics</h3><pre>${escapeHtml(JSON.stringify(metrics, null, 2))}</pre><h3>Morning review queue</h3><pre>${escapeHtml(JSON.stringify(review, null, 2))}</pre></section>
<footer>Generated locally from saved files; no network calls are made.</footer></main><script>function filterProofs(query){const needle=query.trim().toLowerCase();document.querySelectorAll('.proof-card').forEach(card=>{card.hidden=needle!==''&&!card.dataset.search.toLowerCase().includes(needle)})}</script></body></html>`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node bin/dashboard.js <shift-id>');
    process.stdout.write(generateDashboard({ shiftId: process.argv[2] }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
