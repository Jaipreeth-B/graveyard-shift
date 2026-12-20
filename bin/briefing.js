#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_FACTS = join(ROOT, 'runs/2026-12-19T1623-shift/report-facts.json');
const FIX_STATE = join(ROOT, 'runs/2026-12-19T1623-shift/fix-144/state.json');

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

const audit = {
  uniqueFlags: 37,
  movedExpressions: 6,
  zeroDirectMutants: 34,
  overlap: 3,
  oversizedDiffs: [49, 24],
};

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function assertFacts(facts, fixState) {
  const counts = facts.counts;
  if (facts.wallClockHours !== 6.58 || counts.tried !== 175 || counts.proven !== 69 ||
      counts.refused !== 104 || counts.crewErrorFixes !== 2 || facts.targets.length !== 5) {
    throw new Error('The preserved Dec 19 report facts do not match the V2 handover contract.');
  }
  const fix = fixState.steps?.prover_prove?.evidence;
  if (fixState.runId !== 'fix-144' || fixState.steps?.prover_prove?.proven !== false ||
      fix?.tests?.passing !== 1078 || fix?.mutation?.killed !== 9 || fix?.mutation?.total !== 10 ||
      fix?.mutation?.changedLine?.total !== 4 || fix?.mutation?.changedLine?.killed !== 3) {
    throw new Error('The preserved fix-144 state does not match the V2 handover contract.');
  }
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
  const sourceFix40 = link('fix 40 recorded evidence', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/df24645/runs/2026-12-19T1623-shift/fix-40/log.jsonl');
  const commit144 = link('fix-144 recorded evidence', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/df24645/runs/2026-12-19T1623-shift/fix-144/state.json');
  const originalReport = link('original report.md', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/df24645/runs/2026-12-19T1623-shift/report.md');
  const oversized82 = link('fix-82 state', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/df24645/runs/2026-12-19T1623-shift/fix-82/state.json');
  const oversized148 = link('fix-148 state', 'https://github.com/MohanaKrishna090033/graveyard-shift/blob/df24645/runs/2026-12-19T1623-shift/fix-148/state.json');
  const wallClock = `${Math.floor(facts.wallClockHours)}h${String(Math.round((facts.wallClockHours % 1) * 60)).padStart(2, '0')}`;
  const testsPassing = fixEvidence.tests.passing.toLocaleString('en-US');
  const mutationScore = `${fixEvidence.mutation.killed}/${fixEvidence.mutation.total}`;
  const changedLineScore = `${fixEvidence.mutation.changedLine.killed}/${fixEvidence.mutation.changedLine.total}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>V2 judge morning handover — Dec 19</title>
<style>
:root{color-scheme:light;--ink:#18212b;--muted:#53616f;--paper:#f7f4ed;--card:#fff;--accent:#a33b2d;--line:#d9d2c6}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:1rem/1.55 system-ui,-apple-system,sans-serif}main{max-width:70rem;margin:auto;padding:2rem 1rem 4rem}header{border-bottom:2px solid var(--ink);padding:2rem 0 1.5rem}h1,h2{font-family:Georgia,serif;line-height:1.1}h1{font-size:clamp(2.4rem,7vw,5rem);margin:.2rem 0}h2{font-size:clamp(1.7rem,4vw,2.5rem);margin:0 0 1rem}p{max-width:70ch}.kicker{color:var(--accent);font-weight:700;letter-spacing:.08em;text-transform:uppercase}.lede{font-size:1.2rem;color:var(--muted)}section{padding:2.5rem 0;border-bottom:1px solid var(--line)}.stats,.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:.8rem;margin:1.5rem 0}.card{background:var(--card);border:1px solid var(--line);padding:1rem;border-radius:.65rem}.number{display:block;font:700 2rem Georgia,serif}.label{color:var(--muted)}ul{padding-left:1.3rem}a{color:#8d2e24;font-weight:650}aside{border-left:4px solid var(--accent);padding:.8rem 1rem;background:#fff8f4;margin:1.2rem 0}code{background:#ece7de;padding:.12rem .3rem;border-radius:.25rem}footer{color:var(--muted);padding-top:2rem;font-size:.9rem}
</style>
</head>
<body><main>
<header><div class="kicker">V2 judge handover · Dec 19, 2026</div><h1>Graveyard Shift</h1><p class="lede">A read-only morning brief from the preserved report facts and the fix-144 state. No server, credentials, or JavaScript required.</p></header>
<section aria-labelledby="night"><h2 id="night">The night in one glance</h2><div class="stats">
<div class="card"><span class="number">${wallClock}</span><span class="label">elapsed wall clock</span></div>
<div class="card"><span class="number">${facts.counts.tried}</span><span class="label">attempts</span></div>
<div class="card"><span class="number">${facts.counts.proven}</span><span class="label">staged / proven</span></div>
<div class="card"><span class="number">${facts.counts.refused}</span><span class="label">refused</span></div>
<div class="card"><span class="number">${facts.counts.crewErrorFixes}</span><span class="label">unfinished crew-error fixes</span></div>
</div><p>Five projects were in scope. The planned kill was recovered without repeating Tirion work.</p><ul>${projects}</ul></section>
<section aria-labelledby="receipts"><h2 id="receipts">Receipts and handovers</h2><p>Four fork handovers are linked below. These are links only; this brief does not contact GitHub or any other service.</p><ul>${handoverLinks}</ul><p>Original source receipts: ${sourceFix1}; ${sourceFix40}; ${commit144}.</p><p>${originalReport} is the preserved source report. Oversized commit evidence: ${oversized82} and ${oversized148}.</p></section>
<section aria-labelledby="fix"><h2 id="fix">Main interaction: Fix 144</h2><div class="grid"><div class="card"><span class="number">${testsPassing}</span><span class="label">tests passing</span></div><div class="card"><span class="number">${mutationScore}</span><span class="label">overall mutation score</span></div></div><p>Approve or hold?</p><details><summary>Reveal the recorded verdict</summary><p>${commit144} was <strong>refused before scan</strong>: a fake bug on the changed line survived mutation testing, so no SonarQube scan or staging landing was attempted.</p><p>Changed-line mutation score: <strong>${changedLineScore}</strong>.</p><p><strong>Local reconstruction:</strong> an XML comment split had original <code>42</code>, candidate <code>42</code>, and injected fault <code>4</code>.</p><p><strong>Answer:</strong> hold. The proof stopped at mutation, before scan.</p></details></section>
<section aria-labelledby="audit"><h2 id="audit">Historic audit: evidence gap</h2><aside><strong>This is an evidence gap, not a success claim.</strong> The separate historic audit found ${audit.uniqueFlags} unique evidence flags: ${audit.movedExpressions} moved expressions, ${audit.zeroDirectMutants} with zero direct mutants, ${audit.overlap} overlaps, and two oversized diffs (${audit.oversizedDiffs.join(' and ')}).</aside><p>These historic audit counts are separate from the saved night verdict and do not turn incomplete proof evidence into a green result.</p></section>
<footer>Generated locally from <code>runs/2026-12-19T1623-shift/report-facts.json</code> and <code>runs/2026-12-19T1623-shift/fix-144/state.json</code>. Usage: <code>node bin/briefing.js &gt; morning.html</code>.</footer>
</main></body></html>`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.stdout.write(generateBriefing());
}
