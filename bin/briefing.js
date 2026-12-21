#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_FACTS = join(ROOT, 'runs/2026-12-19T1623-shift/report-facts.json');
const FIX_STATE = join(ROOT, 'runs/2026-12-19T1623-shift/fix-144/state.json');
const SAVED_STATE_BASE = 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/e51fd2f/';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');
const text = (value) => escapeHtml(value);
const link = (label, href) => `<a href="${escapeHtml(href)}">${text(label)}</a>`;

const handovers = [
  ['validator.js', 'https://github.com/MohanaKrishna090033/validator.js/pull/1'],
  ['opentype.js', 'https://github.com/MohanaKrishna090033/opentype.js/pull/1'],
  ['exceljs', 'https://github.com/MohanaKrishna090033/exceljs/pull/1'],
  ['mathjs', 'https://github.com/MohanaKrishna090033/mathjs/pull/1'],
];

const audit = { uniqueFlags: 37, movedExpressions: 6, zeroDirectMutants: 34, overlap: 3, oversizedDiffs: [49, 24] };

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function enrichFixes(fixes, shiftId) {
  return fixes.map((fix) => {
    try {
      const state = readJson(join(ROOT, 'runs', shiftId, fix.runId, 'state.json'));
      const evidence = state.steps?.prover_prove?.evidence;
      return { ...fix, testsPassing: evidence?.tests?.passing ?? fix.testsPassing, mutation: evidence?.mutation ?? fix.mutation, sonar: evidence?.sonar ?? fix.sonar, statePath: savedStateLink(shiftId, fix.runId) };
    } catch {
      return { ...fix, statePath: savedStateLink(shiftId, fix.runId) };
    }
  });
}

function assertFacts(facts, fixState) {
  const counts = facts.counts;
  if (facts.wallClockHours !== 6.58 || counts.tried !== 175 || counts.proven !== 69 ||
      counts.refused !== 104 || counts.crewErrorFixes !== 2 || facts.targets.length !== 5 ||
      !Array.isArray(facts.fixes) || facts.fixes.length !== counts.tried) {
    throw new Error('The preserved Dec 19 report facts do not match the V3 handover contract.');
  }
  const fix = fixState.steps?.prover_prove?.evidence;
  if (fixState.runId !== 'fix-144' || fixState.steps?.prover_prove?.proven !== false ||
      fix?.tests?.passing !== 1078 || fix?.mutation?.killed !== 9 || fix?.mutation?.total !== 10 ||
      fix?.mutation?.changedLine?.total !== 4 || fix?.mutation?.changedLine?.killed !== 3) {
    throw new Error('The preserved fix-144 state does not match the V3 handover contract.');
  }
}

function recommendationFor(fix) {
  if (fix.failedAt === 'mutation' && (fix.mutation?.survived > 0 || fix.mutation?.survivors?.length > 0)) {
    return 'Add or strengthen a test that kills the surviving mutant, then rerun proof.';
  }
  if (fix.failedAt === 'mutation') return 'Review the mutation score and strengthen the fix or its tests, then rerun proof.';
  if (fix.failedAt === 'tests') return 'Repair the failing test suite before rerunning proof.';
  if (fix.failedAt === 'sonar') return 'Resolve the remaining SonarQube issue and rerun the recorded proof.';
  return 'Rework the fix for this file and rerun the complete proof stages.';
}

function fixStatus(fix) {
  return fix.crewError || fix.failedAt === 'crew_error' ? 'Execution Failures' : fix.outcome === 'proven' ? 'Staged for Review' : 'Held for Verification';
}

function diagnosticFor(fix) {
  if (fix.runId === 'fix-83') return 'ExcelJS Stryker dry run produced no readable report twice. Verify a fresh report, retry with single concurrency, and keep the fix held unless a valid report proves the changed line.';
  if (fix.runId === 'fix-166') return 'Dayjs Surgeon exhausted recovery twice. Retry only with focused instructions for the exact issue; do not repeat successful work or exceed the bounded retry.';
  return null;
}

function savedStateLink(shiftId, runId) {
  return `${SAVED_STATE_BASE}runs/${shiftId}/${runId}/state.json`;
}

function formatScore(value) {
  return value == null || !Number.isFinite(Number(value)) ? null : `${(Number(value) * 100).toFixed(1).replace(/\.0$/, '')}%`;
}

export function formatFixCard(fix, { shiftId = '2026-12-19T1623-shift' } = {}) {
  const file = fix.changedFile ?? fix.issue?.file ?? 'unknown file';
  const status = fixStatus(fix);
  const score = fix.mutation ? `${fix.mutation.killed}/${fix.mutation.total}` : 'not run';
  const directScore = fix.mutation?.changedLine?.total
    ? `${fix.mutation.changedLine.killed}/${fix.mutation.changedLine.total}`
    : fix.directScore ?? null;
  const gate = fix.sonar?.gate ?? null;
  const statePath = fix.statePath ?? savedStateLink(shiftId, fix.runId);
  const diagnostic = diagnosticFor(fix);
  const search = [fix.runId, fix.target, file, fix.issue?.rule, fix.reason, status].join(' ');
  const detail = [
    `<div><dt>target</dt><dd>${text(fix.target ?? 'n/a')}</dd></div>`,
    `<div><dt>tests passing</dt><dd>${text(fix.testsPassing ?? 'n/a')}</dd></div>`,
    `<div><dt>gate</dt><dd>${text(gate ?? 'unknown')}</dd></div>`,
    `<div><dt>direct score</dt><dd>${text(directScore ?? 'unknown')}</dd></div>`,
    `<div><dt>mutants</dt><dd>${text(score)}</dd></div>`,
  ].join('');
  const explanation = diagnostic ? `<p class="diagnostic"><strong>Diagnostic:</strong> ${text(diagnostic)}</p>` : '';
  return `<article class="proof-card" data-search="${text(search)}"><div class="card-top"><strong>${text(fix.runId)}</strong><span class="badge ${status === 'Staged for Review' ? 'good' : status === 'Execution Failures' ? 'unfinished' : 'hold'}">${status}</span></div><h3>${text(file)}</h3><p>${text(fix.reason)}</p>${explanation}<dl>${detail}<div><dt>saved state</dt><dd>${link('open state', statePath)}</dd></div></dl></article>`;
}

export function buildRecommendations(fixes) {
  const groups = new Map();
  for (const fix of fixes.filter((item) => item.outcome !== 'proven' && !item.crewError && item.failedAt !== 'crew_error')) {
    const target = fix.target ?? 'unknown target';
    const file = fix.changedFile ?? fix.issue?.file ?? 'unknown file';
    const reason = fix.reason ?? 'proof refused';
    const key = `${target}\u0000${file}\u0000${reason}`;
    const group = groups.get(key) ?? { target, file, reason, seconds: 0, count: 0, ids: [], recommendation: recommendationFor(fix) };
    group.seconds += Math.max(0, Number(fix.proveSeconds) || 0);
    group.count += 1;
    group.ids.push(fix.runId ?? `fix-${fix.n}`);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count).map((group) => {
    const minutes = (Math.round((group.seconds / 60) * 10) / 10).toFixed(1);
    return `<article class="recommendation"><div class="card-top"><strong>${text(group.target)} · ${text(group.file)}</strong><span class="badge hold">${text(group.count)} fixes · ${text(minutes)} min</span></div><p><strong>Reason:</strong> ${text(group.reason)}</p><p><strong>Action:</strong> ${text(group.recommendation)}</p><p class="ids"><strong>IDs:</strong> ${group.ids.map(text).join(', ')}</p></article>`;
  }).join('');
}

export function generateBriefing({ factsPath = REPORT_FACTS, fixStatePath = FIX_STATE } = {}) {
  const report = readJson(factsPath);
  const facts = report.facts;
  const fixState = readJson(fixStatePath);
  assertFacts(facts, fixState);

  const fixEvidence = fixState.steps.prover_prove.evidence;
  const projects = facts.targets.map((target) => `<li>${text(target.name)} — ${text(target.proven)} proven, ${text(target.refused)} refused</li>`).join('');
  const handoverLinks = handovers.map(([name, href]) => `<li>${link(`${name} fork handover`, href)}</li>`).join('');
  const sourceFix1 = link('fix 1 source receipt', `https://github.com/MohanaKrishna090033/validator.js/commit/${facts.fixes.find((item) => item.n === 1).commit}`);
  const sourceFix40 = link('fix 40 recorded evidence', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/e51fd2f/runs/2026-12-19T1623-shift/fix-40/log.jsonl');
  const commit144 = link('fix-144 recorded evidence', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/e51fd2f/runs/2026-12-19T1623-shift/fix-144/state.json');
  const originalReport = link('original report.md', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/e51fd2f/runs/2026-12-19T1623-shift/report.md');
  const oversized82 = link('fix-82 state', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/e51fd2f/runs/2026-12-19T1623-shift/fix-82/state.json');
  const oversized148 = link('fix-148 state', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/e51fd2f/runs/2026-12-19T1623-shift/fix-148/state.json');
  const wallClock = `${Math.floor(facts.wallClockHours)}h${String(Math.round((facts.wallClockHours % 1) * 60)).padStart(2, '0')}`;
  const testsPassing = fixEvidence.tests.passing.toLocaleString('en-US');
  const mutationScore = `${fixEvidence.mutation.killed}/${fixEvidence.mutation.total}`;
  const changedLineScore = `${fixEvidence.mutation.changedLine.killed}/${fixEvidence.mutation.changedLine.total}`;
  const fixes = enrichFixes(facts.fixes, facts.shiftId);
  const proofCards = fixes.map((fix) => formatFixCard(fix, { shiftId: facts.shiftId })).join('');
  const recommendations = buildRecommendations(fixes);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>V4 judge dashboard — Dec 19</title>
<style>
:root{color-scheme:dark;--navy:#071522;--panel:#0d2330;--panel2:#102b39;--ink:#e9f5f3;--muted:#9bb7b9;--teal:#45d1c0;--amber:#f5b942;--line:#214553;--red:#ff8a73}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 80% 0,#123746,var(--navy) 45%);color:var(--ink);font:1rem/1.55 system-ui,-apple-system,sans-serif}main{max-width:78rem;margin:auto;padding:1.2rem 1rem 4rem}header{padding:2rem 0;border-bottom:1px solid var(--line)}h1,h2,h3{line-height:1.1}h1{font-size:clamp(2.6rem,7vw,5.6rem);margin:.2rem 0;color:#fff}h2{font-size:clamp(1.6rem,4vw,2.4rem);margin:0 0 1rem}h3{margin:.7rem 0;font-size:1.05rem;color:var(--teal)}p{max-width:75ch}.kicker{color:var(--amber);font-weight:800;letter-spacing:.1em;text-transform:uppercase}.lede{font-size:1.15rem;color:var(--muted)}section{padding:2.4rem 0;border-bottom:1px solid var(--line)}.stats,.grid,.proof-grid,.recommendations{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:.85rem;margin:1.3rem 0}.stats>*,.grid>*,.proof-grid>*,.recommendations>*{min-width:0}.card,.proof-card,.recommendation{background:linear-gradient(145deg,var(--panel2),var(--panel));border:1px solid var(--line);padding:1rem;border-radius:.8rem;box-shadow:0 8px 24px #0003}.number{display:block;font:700 2rem Georgia,serif;color:var(--teal)}.label,dt{color:var(--muted)}ul{padding-left:1.3rem}a{color:var(--teal);font-weight:700}.amber,aside{border-left:4px solid var(--amber);padding:.8rem 1rem;background:#2a2414;margin:1.2rem 0}code{background:#173541;padding:.12rem .3rem;border-radius:.25rem}.toolbar{display:flex;gap:.8rem;align-items:center;flex-wrap:wrap;margin:1rem 0}.toolbar input{flex:1;min-width:15rem;background:#071923;border:1px solid var(--line);border-radius:.5rem;color:var(--ink);padding:.75rem}.card-top{display:flex;justify-content:space-between;gap:.5rem;align-items:center}.badge{border-radius:99px;padding:.18rem .55rem;font-size:.75rem;font-weight:800;letter-spacing:.05em}.good{color:#071522;background:var(--teal)}.hold{color:#251b08;background:var(--amber)}.proof-card p,.recommendation p{color:var(--muted);font-size:.9rem;overflow-wrap:anywhere}.proof-card,.recommendation,h3,dd{overflow-wrap:anywhere}.proof-card dl{display:flex;gap:1rem;margin:.8rem 0 0;flex-wrap:wrap}.proof-card dd{margin:0;color:var(--ink);font-weight:700}.proof-card dt{font-size:.72rem;text-transform:uppercase}.ids{word-break:break-word;overflow-wrap:anywhere}footer{color:var(--muted);padding-top:2rem;font-size:.9rem}.diagnostic{border-left:3px solid var(--red);padding:.6rem .8rem;background:#351d1b;color:#ffd9d2;font-size:.9rem}.unfinished{color:#fff;background:var(--red)}@media(max-width:35rem){main{padding-inline:.75rem}.stats,.grid,.proof-grid,.recommendations{grid-template-columns:1fr}}
</style></head><body><main>
<header><div class="kicker">V4 judge dashboard · Dec 19, 2026</div><h1>Graveyard Shift</h1><p class="lede">A read-only, offline dashboard built from preserved report facts and fix state. No server, credentials, or JavaScript service calls are required.</p></header>
<section aria-labelledby="night"><h2 id="night">The night in one glance</h2><div class="stats"><div class="card"><span class="number">${wallClock}</span><span class="label">elapsed wall clock</span></div><div class="card"><span class="number">${facts.counts.tried}</span><span class="label">attempts</span></div><div class="card"><span class="number">${facts.counts.proven}</span><span class="label">Staged for Review</span></div><div class="card"><span class="number">${facts.counts.refused}</span><span class="label">Held for Verification</span></div><div class="card"><span class="number">${facts.counts.crewErrorFixes}</span><span class="label">Execution Failures</span></div></div><p>Five projects were in scope. The planned kill was recovered without repeating Tirion work.</p><ul>${projects}</ul></section>
<section aria-labelledby="receipts"><h2 id="receipts">Receipts and handovers</h2><p>Four fork handovers are linked below. These are links only; this brief does not contact GitHub or any other service.</p><ul>${handoverLinks}</ul><p>Original source receipts: ${sourceFix1}; ${sourceFix40}; ${commit144}.</p><p>${originalReport} is the preserved source report. Oversized commit evidence: ${oversized82} and ${oversized148}.</p></section>
<section aria-labelledby="fix"><h2 id="fix">Main interaction: Fix 144</h2><div class="grid"><div class="card"><span class="number">${testsPassing}</span><span class="label">tests passing</span></div><div class="card"><span class="number">${mutationScore}</span><span class="label">overall mutation score</span></div></div><p>Approve or hold?</p><aside><strong>Execution failures needing verification:</strong> <code>fix-83</code> — ${text(diagnosticFor({ runId: 'fix-83' }))} <code>fix-166</code> — ${text(diagnosticFor({ runId: 'fix-166' }))}</aside><details><summary>Reveal the recorded verdict</summary><p>${commit144} was <strong>refused before scan</strong>: a fake bug on the changed line survived mutation testing, so no SonarQube scan or staging landing was attempted.</p><p>Changed-line mutation score: <strong>${changedLineScore}</strong>.</p><p><strong>Local reconstruction:</strong> an XML comment split had original <code>42</code>, candidate <code>42</code>, and injected fault <code>4</code>.</p><p><strong>Answer:</strong> hold. The proof stopped at mutation, before scan.</p></details></section>
<section aria-labelledby="proofs"><h2 id="proofs">All saved proof cards</h2><div class="toolbar"><label for="proof-search">Search saved fixes</label><input id="proof-search" type="search" placeholder="file, reason, fix ID, status…" autocomplete="off" oninput="const q=this.value.trim().toLowerCase();const cards=[...document.querySelectorAll('.proof-card')];let n=0;cards.forEach(card=>{const show=!q||card.dataset.search.toLowerCase().includes(q);card.hidden=!show;if(show)n+=1});document.getElementById('proof-count').textContent=n+' of '+cards.length+' cards'"><span id="proof-count">${facts.fixes.length} cards</span></div><div class="proof-grid" id="proof-cards">${proofCards}</div></section>
<section aria-labelledby="recommendations"><h2 id="recommendations">Actionable refusal recommendations</h2><p>Refusals are grouped by target file and reason. Minutes are the summed proof time for each group; IDs link the recommendation back to saved run records.</p><div class="recommendations">${recommendations}</div></section>
<section aria-labelledby="audit"><h2 id="audit">Historic audit: evidence gap</h2><aside><strong>Evidence gap, not a success claim.</strong> The later review found 37 unique evidence flags: 37 of 69 proven fixes were flagged, including 34 with zero direct mutants, six moved expressions (6 moved expressions), and three overlaps (3 overlaps). Two oversized diffs were also recorded (${audit.oversizedDiffs.join(' and ')}).</aside><p>These historic audit counts are separate from the saved night verdict and do not turn incomplete proof evidence into a green result.</p></section>
<footer>Generated locally from <code>runs/2026-12-19T1623-shift/report-facts.json</code> and <code>runs/2026-12-19T1623-shift/fix-144/state.json</code>. Usage: <code>node bin/briefing.js &gt; morning.html</code>.</footer>
</main></body></html>`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.stdout.write(generateBriefing());
