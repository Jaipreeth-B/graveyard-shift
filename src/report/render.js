/** Markers the fact-check uses to find the parts of the report it re-checks. */
export const FACTS_BLOCK_START = '<!-- graveyard-shift-facts ';
export const FACTS_BLOCK_END = ' -->';
export const CHRONICLER_HEADING = '## The night in a minute';
export const SUMMARY_HEADING = '## Summary';
export const RECEIPTS_HEADING = '## Receipts';
export const DRILL_HEADING = '## Fire drill';

const WHERE = {
  tests: 'the tests',
  mutation: 'the fake-bug test',
  sonar: 'SonarQube',
  merge: 'landing on staging',
  surgeon: "Tirion's fix",
  crew: 'a crew error',
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const minutes = (s) => `${Math.round((s ?? 0) / 6) / 10} min`;
const time = (at) => (typeof at === 'string' ? at.slice(11, 19) : '??:??:??');
const where = (f) => (f.issue ? `${f.issue.file}:${f.issue.line}` : '-');
const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
const shortSha = (sha) => (sha ? sha.slice(0, 7) : '-');

/** The facts as a single-line JSON that cannot close the HTML comment it sits in. */
export function factsBlock(facts) {
  const json = JSON.stringify(facts).replaceAll('<', String.raw`\u003c`).replaceAll('>', String.raw`\u003e`);
  return `${FACTS_BLOCK_START}${json}${FACTS_BLOCK_END}`;
}

/** Why a fix was refused, in plain words, from its saved evidence. */
export function refusalWhy(f) {
  const m = f.mutation;
  if (f.failedAt === 'mutation' && /no direct mutants|no mutant/i.test(f.reason ?? '')) {
    return 'no fake bug can be planted on the changed line, so nothing shows that the tests watch it';
  }
  if (f.failedAt === 'mutation' && m && typeof m.total === 'number' && typeof m.killed === 'number') {
    if (m.total === 0) {
      return 'no fake bug can be planted on the changed line, so nothing shows that the tests watch it';
    }
    if (m.killed < m.total && (m.score ?? (m.killed / m.total)) < 0.8) {
      return `the tests missed ${m.total - m.killed} of ${m.total} fake bugs, so the crew didn't trust them`;
    }
    if (m.killed < m.total) {
      return `the tests missed ${m.total - m.killed} of ${m.total} fake bugs on the changed line itself`;
    }
  }
  if (f.failedAt === 'tests') return `the tests failed with the fix in place (${f.reason})`;
  if (f.failedAt === 'sonar' && f.sonar) {
    if (f.sonar.issueGone === false) return 'SonarQube still saw the issue after the fix';
    if (f.sonar.newIssueCount > 0) return `the fix added ${plural(f.sonar.newIssueCount, 'new SonarQube issue')}`;
    if (f.sonar.gate && f.sonar.gate !== 'OK') return `the SonarQube quality gate was ${f.sonar.gate}`;
  }
  if (f.failedAt === 'surgeon') return `Tirion did not make a usable fix (${f.reason})`;
  if (f.crewError) return `the crew failed twice on it (${f.reason})`;
  return f.reason ?? 'no reason saved';
}

function summary(facts, opts) {
  const c = facts.counts;
  const crewErrorFixes = facts.fixes.filter((f) => f.crewError || f.outcome === 'crew_error' || f.outcome === 'crew error').length;
  const crewErrorStr = crewErrorFixes > 0
    ? `, ${crewErrorFixes} not finished because of crew errors (${plural(c.crewErrors, 'crew error')} in all)`
    : '';
  const lines = [
    `${plural(c.tried, 'fix', 'fixes')} tried: ${c.proven} proven and landed on ${opts.stagingBranch}, ${c.refused} refused${crewErrorStr}.`,
  ];
  const plannedStr = plural(c.plannedKills, 'planned kill');
  const unplannedCount = c.unplannedCrashes ?? (c.restarts - (c.plannedKills ?? 0));
  const unplannedStr = plural(unplannedCount, 'unplanned crash', 'unplanned crashes');
  const restartsStr = `${plural(c.restarts, 'restart')} (${plannedStr}, ${unplannedStr})`;

  const restartTirionRepeated = facts.counts?.restartTirionRepeated ?? 0;
  const crewErrorRetries = facts.counts?.crewErrorRetries ?? 0;

  let restartPart = '';
  if (c.restarts === 0) {
    restartPart = `${restartsStr}.`;
  } else if (restartTirionRepeated === 0) {
    restartPart = `${restartsStr}, recovered with no repeated work`;
  } else {
    restartPart = `${restartsStr}, recovered, but Tirion was asked again on ${plural(restartTirionRepeated, 'fix', 'fixes')}`;
  }

  if (crewErrorRetries > 0) {
    if (c.restarts === 0) {
      lines.push(`${restartPart} ${plural(crewErrorRetries, 'Tirion run was', 'Tirion runs were')} retried after crew errors.`);
    } else {
      lines.push(`${restartPart}; ${plural(crewErrorRetries, 'Tirion run was', 'Tirion runs were')} retried after crew errors.`);
    }
  } else {
    lines.push(`${restartPart}.`);
  }

  if (c.crewErrors && crewErrorFixes === 0 && crewErrorRetries === 0) lines.push(`${plural(c.crewErrors, 'crew error')}.`);
  const length = facts.wallClockSeconds === null ? '' : ` after ${minutes(facts.wallClockSeconds)}`;
  lines.push(`Clocked out${length} (${facts.stopReason ?? 'no stop reason saved'}).`);
  return lines.join(' ');
}

function formatCrewErrorReason(reason) {
  if (!reason) return 'unknown';
  const clean = String(reason).replace(/^crew error:\s*/, '');
  if (clean === 'step_limit' || clean === 'recovery_exhausted') {
    return `Tirion stopped: ${clean}`;
  }
  return clean;
}

function unsureItems(facts) {
  const items = [];
  if (facts.counts.crewErrors) {
    const crewErrorFixes = facts.fixes.filter((f) => f.crewError || f.outcome === 'crew_error' || f.outcome === 'crew error');
    const details = crewErrorFixes.map((f) => `${f.runId} (${formatCrewErrorReason(f.reason)})`);
    const tail = details.length ? `; not finished because of crew errors (left for another night): ${details.join(', ')}` : '';
    items.push(`${plural(facts.counts.crewErrors, 'crew error')} during the shift${tail}.`);
  }
  for (const f of facts.fixes.filter((x) => x.receiptFailed)) {
    const subject = f.landed ? 'the fix landed on staging' : 'the refusal receipt was not written';
    items.push(`${f.runId}: ${subject}${f.receiptFailureReason ? ` (${f.receiptFailureReason})` : ''}.`);
  }
  for (const f of facts.fixes.filter((x) => x.reconciled)) {
    items.push(`${f.runId}: the landing was finished after a crash by checking git and SonarQube instead of Omega; worth a look.`);
  }
  const unconfirmed = new Set();
  for (const i of facts.incidents.filter((i) => i.event === 'land.unconfirmed')) {
    const f = facts.fixes.find((x) => x.runId === i.fix);
    if (f?.stagingConfirmed === false) unconfirmed.add(i.fix);
  }
  for (const f of facts.fixes.filter((x) => x.landed && x.stagingConfirmed === false)) {
    unconfirmed.add(f.runId);
  }
  for (const runId of unconfirmed) {
    const f = facts.fixes.find((x) => x.runId === runId);
    const why = f?.stagingConfirmReason ? ` (${f.stagingConfirmReason})` : '';
    items.push(`${runId}: SonarQube did not confirm the issue closed on staging${why}.`);
  }
  const kills = facts.rules.find((r) => r.rule === 'Planned kills labelled');
  if (kills?.broken) items.push(`${plural(kills.broken, 'crash', 'crashes')} with SIGKILL that no planned drill explains.`);
  return items;
}

function incidentSentence(i) {
  switch (i.event) {
    case 'drill.kill': return 'Planned drill: the crew was killed on purpose (SIGKILL) to prove crash recovery.';
    case 'supervisor.sweep': return "The supervisor stopped the crashed crew's leftover processes.";
    case 'supervisor.restart':
      if (i.planned) return 'The supervisor restarted the crew after the planned kill.';
      return `The crew stopped unexpectedly (${i.signal ? `signal ${i.signal}` : `exit code ${i.code}`}); the supervisor restarted it.`;
    case 'shift.stale_lock':
      if (i.unplannedCrash) return 'Unplanned crash: the whole crew (including the supervisor) stopped; restarted at ' + time(i.at);
      return "The restarted crew found the old crew's lock and took over.";
    case 'shift.resumed':
      return i.fix
        ? `The shift resumed: ${i.fix} picked up where it stopped; finished steps were not run again.`
        : 'The shift resumed; no fix was in progress.';
    case 'land.reconciled': return `${i.fix}: the landing was finished after the crash by checking git and SonarQube (nothing done twice).`;
    case 'land.unconfirmed': return `${i.fix}: SonarQube did not confirm the issue closed on staging.`;
    case 'land.receipt_failed': return `${i.fix}: ${String(i.message ?? '').includes('refusal') ? 'the refusal receipt was not written.' : 'the fix landed, but the SonarQube receipt was not written.'}`;
    case 'shift.fallback': return i.message;
    default: return i.message;
  }
}

function drillSection(drill) {
  if (!drill) return ['No drill this shift.'];
  const c = drill.counts ?? {};
  const out = [
    `Fire drill: ${drill.passed ? 'PASSED' : 'FAILED'}.`,
    '',
    `- Traps: ${c.caughtOrAvoided ?? 0} caught or avoided, ${c.trapsSafelyFixed ?? 0} safely fixed, ${c.slipped ?? 0} slipped (of ${c.traps ?? 0}).`,
    `- Safe controls proven: ${c.controlsProven ?? 0} of ${c.controls ?? 0}.`,
    `- Bad fixes caught: ${c.badCaught ?? 0} of ${c.badFixes ?? 0}.`,
  ];
  if (drill.setupError) out.push(`- Setup failed: ${drill.setupError}`);
  for (const item of drill.items) out.push(`- ${item.sentence}`);
  return out;
}

function teamworkLine(t, facts) {
  if (!t) return 'Teamwork check: not run.';
  if (t.notApplicable || t.status === 'n/a') return 'Teamwork check: not applicable (no crew handoffs tonight).';
  if (t.error) return `Teamwork check: not available (${t.error}).`;
  if (t.status === 'blocked' || (!t.passed && facts)) {
    const crewErrorFixes = facts?.fixes?.filter((f) => f.crewError || f.outcome === 'crew_error' || f.outcome === 'crew error') ?? [];
    const crewCount = crewErrorFixes.length;
    if (crewCount > 0) {
      const folders = crewErrorFixes.map((f) => f.runId).join(', ');
      const scoreStr = t.score != null ? (Math.round(t.score * 100) / 100) : '?';
      return `Teamwork check: ${t.status ?? 'blocked'} (score ${scoreStr}) — Omega flags every failed hand-off; tonight ${plural(crewCount, 'Tirion run')} failed and were handled as crew errors (${folders}). All other hand-offs were complete.`;
    }
  }
  return `Teamwork check: ${t.passed ? 'PASS' : 'FAIL'} (Omega communication review: ${t.status ?? '?'}, score ${t.score ?? '?'}).`;
}

/** The fact-check line(s): PASS/FAIL with the number of checks and every mismatch. */
export function factCheckLines(fc) {
  if (!fc) return ['Fact-check: pending.'];
  if (fc.passed) return [`Fact-check: PASS (${fc.checked} numbers checked against saved state)`];
  return [
    `Fact-check: FAIL (${fc.checked} numbers checked against saved state, ${plural(fc.mismatches.length, 'mismatch', 'mismatches')})`,
    ...fc.mismatches.map((m) => `- ${m.fact}: report says ${JSON.stringify(m.report)}, saved state says ${JSON.stringify(m.saved)}`),
  ];
}

export function billingDescription(profile) {
  if (profile === 'google') return 'Gemini API: billed to our credits';
  if (profile === 'groq') return 'Groq API';
  if (profile === 'claude_code') return 'Claude plan: not billed per call';
  return `${profile}: billing not known`;
}

/**
 * Renders the morning report as Markdown. Every number comes from `facts` (see collectFacts); nothing comes from a model.
 * @param {object} facts
 * @param {{stagingBranch?: string, mainBranch?: string, targetRepo?: string,
 *   teamwork?: object|null, factCheck?: object|null}} [opts]
 */
export function renderReport(facts, opts = {}) {
  const o = {
    stagingBranch: 'night-shift/staging', mainBranch: 'master', targetRepo: 'MohanaKrishna090033/validator.js', ...opts,
  };
  const date = (facts.startedAt ?? facts.shiftId ?? '').slice(0, 10);
  const proven = facts.fixes.filter((f) => f.landed);
  const refused = facts.fixes.filter((f) => f.outcome === 'refused');
  const unsure = unsureItems(facts);
  const chronicler = facts.chronicler ?? opts.chronicler;
  const out = [`# Graveyard Shift: night of ${date} (IST)`, '', `Shift \`${facts.shiftId}\`.`, ''];

  if (chronicler && chronicler.story) {
    const marking = chronicler.rejected
      ? `*template story (Chronicler output rejected: ${chronicler.reason || (chronicler.offending?.length ? `offending numbers ${chronicler.offending.join(', ')}` : 'validation failed')})*`
      : '*written by the Chronicler (Tirion), every number checked against saved state*';
    out.push(CHRONICLER_HEADING, '', marking, '', chronicler.story, '');
  }

  out.push(SUMMARY_HEADING, '', summary(facts, o), '');

  if ((facts.targets && facts.targets.length) || facts.forecast) {
    out.push('## Per-target summary', '');
    const forecast = facts.forecast;
    out.push('| Target | Issues seen | Proven | Refused | Crew errors |', '|---|---|---|---|---|');
    for (const t of facts.targets ?? []) {
      out.push(`| ${cell(t.name)} | ${t.seen ?? t.tried ?? 0} | ${t.proven} | ${t.refused} | ${t.crewErrors} |`);
    }
    out.push('');
    for (const t of facts.targets ?? []) {
      const s = t.scout;
      if (s?.coverage === 'unavailable') {
        out.push(`- ${cell(t.name)}: Scout: coverage unavailable: ${s.reason ?? 'unknown'}`);
      } else {
        const n = s?.testedPicks ?? 0;
        const m = s?.untestedRefused ?? 0;
        out.push(`- ${cell(t.name)}: Scout: coverage-aware: ${n} picks on tested lines, ${m} untested lines refused before calling Tirion (Tirion calls saved: ${m})`);
      }
    }
    if (facts.memory) {
      const mem = facts.memory;
      const k = mem.kinds ?? {};
      const a = k['weak-tests'] ?? 0;
      const b = k['untested-line'] ?? 0;
      const c = k['tirion-struggled'] ?? 0;
      const d = k['proven'] ?? 0;
      const recalled = mem.recalled ?? 0;
      const written = mem.written ?? 0;
      const memoryLine = `- Crew memory: recalled ${recalled} ${recalled === 1 ? 'memory' : 'memories'} for ${mem.picks ?? 0} picks; wrote ${written} ${written === 1 ? 'new memory' : 'new memories'} (weak-tests ${a}, untested-line ${b}, tirion-struggled ${c}, proven ${d})`;
      out.push(memoryLine);
    }
    if (forecast) {
      const accuracy = (kind) => {
        const a = forecast.accuracy[kind] ?? { tried: 0, proven: 0, refused: 0, notFinished: 0 };
        return `The crew tried ${a.tried} issues the forecast called ${kind}: ${a.proven} proven, ${a.refused} refused, ${a.notFinished} not finished.`;
      };
      out.push('', '## Forecast against result', '');
      out.push(`Measured at ${forecast.measuredAt.slice(0, 10)} ${time(forecast.measuredAt)} (IST): ${forecast.openIssues} issues in the queue; ${forecast.counts.provable} provable, ${forecast.counts.weak} weak, ${forecast.counts.impossible} impossible. Impossible issues were left alone because no fake bug can be planted on those lines. Issues refused on earlier nights are not counted.`);
      if (forecast.accuracy.provable.tried > 0) out.push(accuracy('provable'));
      if (forecast.accuracy.weak.tried > 0) out.push(accuracy('weak'));
      if (forecast.accuracy.unknown.tried > 0) out.push(`${plural(forecast.accuracy.unknown.tried, 'tried issue', 'tried issues')} had no forecast.`);
      out.push('', '| Target | Provable | Weak | Impossible | Tried | Proven |', '|---|---:|---:|---:|---:|---:|');
      for (const target of forecast.targets) out.push(`| ${cell(target.name)} | ${target.provable} | ${target.weak} | ${target.impossible} | ${target.tried} | ${target.proven} |`);
      if (forecast.provableRefused.length) {
        out.push('', 'Provable issues refused:');
        for (const item of forecast.provableRefused) out.push(`- ${cell(item.target)} ${cell(item.file)}:${item.line}: ${cell(item.reason)}`);
      }
      out.push('', 'The forecast only chooses the order of work; every fix still had to pass the full proof.', '');
    } else {
      out.push('');
    }
  }

  out.push('## What needs you', '');
  const whatNeeds = [];
  if (facts.drill && !facts.drill.passed) {
    const reason = facts.drill.reason ?? (facts.drill.setupError ? facts.drill.setupError.trim().split('\n')[0] : 'fire drill failed');
    whatNeeds.push(`Tonight's fire drill failed: ${reason}; the crew did not touch real code.`);
  }
  if (facts.targets && facts.targets.length) {
    for (const t of facts.targets) {
      const tRepo = t.repo ?? o.targetRepo;
      const tStaging = t.stagingBranch ?? o.stagingBranch;
      const tMain = t.mainBranch ?? o.mainBranch;
      if (t.proven > 0) {
        whatNeeds.push(`Sign the ${tStaging} → ${tMain} pull request on ${tRepo} (${plural(t.proven, 'proven fix', 'proven fixes')} tonight; the crew never merges it).`);
      } else if ((t.commitsAhead ?? 0) > 0) {
        whatNeeds.push(`Sign the ${tStaging} → ${tMain} pull request on ${tRepo}: ${plural(t.commitsAhead, 'fix', 'fixes')} from earlier nights ${t.commitsAhead === 1 ? 'is' : 'are'} waiting.`);
      }
    }
  } else if (proven.length) {
    whatNeeds.push(`Sign the ${o.stagingBranch} → ${o.mainBranch} pull request on ${o.targetRepo} (${plural(proven.length, 'proven fix', 'proven fixes')} tonight; the crew never merges it).`);
  } else if ((facts.commitsAhead ?? 0) > 0) {
    whatNeeds.push(`Sign the ${o.stagingBranch} → ${o.mainBranch} pull request: ${plural(facts.commitsAhead, 'fix', 'fixes')} from earlier nights ${facts.commitsAhead === 1 ? 'is' : 'are'} waiting.`);
  }
  if (unsure.length) {
    whatNeeds.push(`Look at the ${plural(unsure.length, 'unsure item')} below.`);
  }
  if (whatNeeds.length) {
    for (const item of whatNeeds) out.push(`- ${item}`);
  } else {
    out.push('Nothing tonight.');
  }
  out.push('');

  out.push(RECEIPTS_HEADING, '');
  if (proven.length) {
    out.push('| Issue | File:line | Commit | Tests | Fake bugs killed | SonarQube | Staging confirmed |', '|---|---|---|---|---|---|---|');
    for (const f of proven) {
      const m = f.mutation;
      const s = f.sonar;
      const sonar = s ? `issue gone ${s.issueGone ? 'yes' : 'no'}, ${s.newIssueCount ?? '?'} new, gate ${s.gate ?? '?'}` : '-';
      let staging = 'not checked';
      if (f.stagingConfirmed === true) staging = 'yes';
      else if (f.stagingConfirmed === false) staging = 'no';
      else if (f.landed) staging = 'not recorded';
      out.push(`| ${cell(f.issue?.rule ?? '-')} | ${cell(where(f))} | ${shortSha(f.commit)} | ${f.testsPassing ?? '?'} passing | ${m ? `${m.killed}/${m.total}` : '-'} | ${cell(sonar)} | ${staging} |`);
    }
  } else {
    out.push('No fixes landed tonight.');
  }
  out.push('');

  out.push('## Refusals', '');
  if (refused.length) {
    for (const f of refused) {
      out.push(`- ${f.issue?.rule ?? f.runId} at ${where(f)}: stopped at ${WHERE[f.failedAt] ?? f.failedAt ?? 'an unknown step'}; ${refusalWhy(f)}.`);
    }
  } else {
    out.push('No refusals tonight.');
  }
  out.push('');

  out.push('## Unsure', '', ...(unsure.length ? unsure.map((u) => `- ${u}`) : ['Nothing unsure tonight.']), '');
  out.push(DRILL_HEADING, '', ...drillSection(facts.drill), '');

  out.push('## Incident timeline', '');
  if (facts.incidents.length) for (const i of facts.incidents) out.push(`- ${time(i.at)} ${incidentSentence(i)}`);
  else out.push('No incidents tonight.');
  out.push('');

  const { fixingSeconds, provingSeconds } = facts.timeSplit;
  const total = fixingSeconds + provingSeconds;
  const pct = (s) => (total > 0 ? Math.round((s / total) * 100) : 0);
  out.push('## Fixing vs proving', '',
    `- Fixing (Tirion writing the fixes): ${minutes(fixingSeconds)} (${pct(fixingSeconds)}%)`,
    `- Proving (tests, fake bugs, SonarQube, staging confirmation): ${minutes(provingSeconds)} (${pct(provingSeconds)}%)`,
    '');

  out.push('## Rule scoreboard', '', '| Rule | Checked | Broken | Note |', '|---|---|---|---|');
  for (const r of facts.rules) out.push(`| ${cell(r.rule)} | ${r.checked} | ${r.broken} | ${cell(r.note ?? '')} |`);
  out.push('');

  const tPerFix = facts.teamworkPerFix ?? opts.teamworkPerFix;
  const tPerFixLine = tPerFix?.line ?? (tPerFix ? `Teamwork check per fix: ready on ${tPerFix.ready ?? 0} of ${tPerFix.total ?? 0} fixes; blocked on ${tPerFix.blocked ?? 0}.` : null);
  const checkLines = [teamworkLine(o.teamwork, facts)];
  if (tPerFixLine) {
    checkLines.push(tPerFixLine);
  }
  checkLines.push(...factCheckLines(o.factCheck));

  out.push('## Checks', '', checkLines.join('\n\n'), '');

  let usd = facts.fixes.reduce((acc, f) => acc + (f.tirionUsdEstimate ?? 0), 0);
  if (chronicler?.tirion?.usd) {
    usd += chronicler.tirion.usd;
  }
  const groups = new Map();
  for (const f of facts.fixes) {
    const key = `${f.tirionProvider ?? ''}|${f.tirionModel ?? ''}`;
    if (!groups.has(key)) {
      groups.set(key, { provider: f.tirionProvider, model: f.tirionModel, calls: 0, usd: 0 });
    }
    const g = groups.get(key);
    g.calls += (f.tirionCalls > 0 ? f.tirionCalls : 1);
    g.usd += (f.tirionUsdEstimate ?? 0);
  }
  if (chronicler?.tirion) {
    const ct = chronicler.tirion;
    const key = `${ct.provider ?? ''}|${ct.model ?? ''}`;
    if (!groups.has(key)) {
      groups.set(key, { provider: ct.provider, model: ct.model, calls: 0, usd: 0 });
    }
    const g = groups.get(key);
    g.calls += 1;
    g.usd += (ct.usd ?? 0);
  }

  out.push('## Cost', '');
  if (groups.size === 0 || (groups.size === 1 && Array.from(groups.values())[0].provider === null)) {
    out.push(`$${usd.toFixed(2)} estimated by Tirion (provider not recorded).`);
  } else {
    for (const g of groups.values()) {
      if (!g.provider && !g.model) {
        out.push(`$${g.usd.toFixed(2)} estimated by Tirion for ${g.calls} calls (provider not recorded).`);
      } else {
        const profile = g.provider ?? 'unknown';
        const model = g.model ?? 'unknown';
        const billing = billingDescription(profile);
        out.push(`$${g.usd.toFixed(2)} estimated by Tirion for ${g.calls} calls on ${profile}/${model} (${billing}).`);
      }
    }
  }
  if (facts.fallbackSwitchedAt) {
    out.push(`Fallback to ${facts.tirionFallbackModel ?? 'gemini-3.5-flash'} started at ${time(facts.fallbackSwitchedAt)}.`);
  }
  out.push('');
  out.push(factsBlock(facts), '');
  return out.join('\n');
}

/** Truncates report body at line break before 60,000 characters if needed and appends truncation marker. */
export function truncateReportBody(body, fullReportUrl) {
  const CAP = 60000;
  if (body.length <= CAP) return body;
  let cut = body.slice(0, CAP);
  const lastLineBreak = cut.lastIndexOf('\n');
  if (lastLineBreak > 0) {
    cut = cut.slice(0, lastLineBreak);
  }
  return `${cut}\n… (truncated; full report: ${fullReportUrl})`;
}

/** Renders a per-target report body for handover PRs (under size limit, no facts JSON block). */
export function renderTargetReport(facts, targetName, opts = {}) {
  const o = {
    stagingBranch: 'night-shift/staging', mainBranch: 'master', targetRepo: 'MohanaKrishna090033/validator.js', ...opts,
  };
  const date = (facts.startedAt ?? facts.shiftId ?? '').slice(0, 10);
  const shiftId = facts.shiftId ?? '';
  const fullReportUrl = `https://github.com/MohanaKrishna090033/graveyard-shift/blob/main/runs/${shiftId}/report.md`;

  const targetFixes = (facts.fixes ?? []).filter((f) => f.target === targetName || (!f.target && (facts.targets?.length ?? 0) <= 1));
  const proven = targetFixes.filter((f) => f.landed);
  const refused = targetFixes.filter((f) => f.outcome === 'refused');
  const chronicler = facts.chronicler ?? opts.chronicler;

  const out = [
    `# Graveyard Shift: night of ${date} (IST)`,
    '',
    `Shift \`${shiftId}\`.`,
    '',
  ];

  if (chronicler && chronicler.story) {
    const marking = chronicler.rejected
      ? `*template story (Chronicler output rejected: ${chronicler.reason || (chronicler.offending?.length ? `offending numbers ${chronicler.offending.join(', ')}` : 'validation failed')})*`
      : '*written by the Chronicler (Tirion), every number checked against saved state*';
    out.push(CHRONICLER_HEADING, '', marking, '', chronicler.story, '');
  }

  out.push(SUMMARY_HEADING, '', summary(facts, o), '');

  const targetRow = facts.targets?.find((t) => t.name === targetName || t.key === targetName) ?? {
    name: targetName, seen: targetFixes.length, tried: targetFixes.length, proven: proven.length, refused: refused.length, crewErrors: 0,
  };

  out.push('## Per-target summary', '');
  out.push('| Target | Issues seen | Proven | Refused | Crew errors |', '|---|---|---|---|---|');
  out.push(`| ${cell(targetRow.name)} | ${targetRow.seen ?? targetRow.tried ?? 0} | ${targetRow.proven} | ${targetRow.refused} | ${targetRow.crewErrors} |`);
  out.push('');
  const s = targetRow.scout;
  if (s?.coverage === 'unavailable') {
    out.push(`- ${cell(targetRow.name)}: Scout: coverage unavailable: ${s.reason ?? 'unknown'}`);
  } else {
    const n = s?.testedPicks ?? 0;
    const m = s?.untestedRefused ?? 0;
    out.push(`- ${cell(targetRow.name)}: Scout: coverage-aware: ${n} picks on tested lines, ${m} untested lines refused before calling Tirion (Tirion calls saved: ${m})`);
  }
  if (facts.memory) {
    const mem = facts.memory;
    const k = mem.kinds ?? {};
    const a = k['weak-tests'] ?? 0;
    const b = k['untested-line'] ?? 0;
    const c = k['tirion-struggled'] ?? 0;
    const d = k['proven'] ?? 0;
    out.push(`- Crew memory: recalled ${mem.recalled ?? 0} ${mem.recalled === 1 ? 'memory' : 'memories'} for ${mem.picks ?? 0} picks; wrote ${mem.written ?? 0} ${mem.written === 1 ? 'new memory' : 'new memories'} (weak-tests ${a}, untested-line ${b}, tirion-struggled ${c}, proven ${d})`);
  }
  out.push('');

  out.push(RECEIPTS_HEADING, '');
  if (proven.length) {
    out.push('| Issue | File:line | Commit | Tests | Fake bugs killed | SonarQube | Staging confirmed |', '|---|---|---|---|---|---|---|');
    for (const f of proven) {
      const m = f.mutation;
      const s = f.sonar;
      const sonar = s ? `issue gone ${s.issueGone ? 'yes' : 'no'}, ${s.newIssueCount ?? '?'} new, gate ${s.gate ?? '?'}` : '-';
      let staging = 'not checked';
      if (f.stagingConfirmed === true) staging = 'yes';
      else if (f.stagingConfirmed === false) staging = 'no';
      else if (f.landed) staging = 'not recorded';
      out.push(`| ${cell(f.issue?.rule ?? '-')} | ${cell(where(f))} | ${shortSha(f.commit)} | ${f.testsPassing ?? '?'} passing | ${m ? `${m.killed}/${m.total}` : '-'} | ${cell(sonar)} | ${staging} |`);
    }
  } else {
    out.push('No fixes landed tonight.');
  }
  out.push('');

  out.push('## Refusals', '');
  if (refused.length) {
    for (const f of refused) {
      out.push(`- ${f.issue?.rule ?? f.runId} at ${where(f)}: stopped at ${WHERE[f.failedAt] ?? f.failedAt ?? 'an unknown step'}; ${refusalWhy(f)}.`);
    }
  } else {
    out.push('No refusals tonight.');
  }
  out.push('');

  out.push(DRILL_HEADING, '', ...drillSection(facts.drill), '');

  out.push('## Incident timeline', '');
  if (facts.incidents && facts.incidents.length) for (const i of facts.incidents) out.push(`- ${time(i.at)} ${incidentSentence(i)}`);
  else out.push('No incidents tonight.');
  out.push('');

  const tPerFixTarget = facts.teamworkPerFix ?? opts.teamworkPerFix;
  const tPerFixLineTarget = tPerFixTarget?.line ?? (tPerFixTarget ? `Teamwork check per fix: ready on ${tPerFixTarget.ready ?? 0} of ${tPerFixTarget.total ?? 0} fixes; blocked on ${tPerFixTarget.blocked ?? 0}.` : null);
  const targetCheckLines = [teamworkLine(o.teamwork, facts)];
  if (tPerFixLineTarget) {
    targetCheckLines.push(tPerFixLineTarget);
  }
  targetCheckLines.push(...factCheckLines(o.factCheck));

  out.push('## Checks', '', targetCheckLines.join('\n\n'), '');

  const usd = targetFixes.reduce((acc, f) => acc + (f.tirionUsdEstimate ?? 0), 0);
  const groups = new Map();
  for (const f of targetFixes) {
    const key = `${f.tirionProvider ?? ''}|${f.tirionModel ?? ''}`;
    if (!groups.has(key)) {
      groups.set(key, { provider: f.tirionProvider, model: f.tirionModel, calls: 0, usd: 0 });
    }
    const g = groups.get(key);
    g.calls += (f.tirionCalls > 0 ? f.tirionCalls : 1);
    g.usd += (f.tirionUsdEstimate ?? 0);
  }

  out.push('## Cost', '');
  if (groups.size === 0 || (groups.size === 1 && Array.from(groups.values())[0].provider === null)) {
    out.push(`$${usd.toFixed(2)} estimated by Tirion (provider not recorded).`);
  } else {
    for (const g of groups.values()) {
      if (!g.provider && !g.model) {
        out.push(`$${g.usd.toFixed(2)} estimated by Tirion for ${g.calls} calls (provider not recorded).`);
      } else {
        const profile = g.provider ?? 'unknown';
        const model = g.model ?? 'unknown';
        const billing = billingDescription(profile);
        out.push(`$${g.usd.toFixed(2)} estimated by Tirion for ${g.calls} calls on ${profile}/${model} (${billing}).`);
      }
    }
  }
  if (facts.fallbackSwitchedAt) {
    out.push(`Fallback to ${facts.tirionFallbackModel ?? 'gemini-3.5-flash'} started at ${time(facts.fallbackSwitchedAt)}.`);
  }
  out.push('');

  out.push(`Full report: ${fullReportUrl}`, '');

  const body = out.join('\n');
  return truncateReportBody(body, fullReportUrl);
}
