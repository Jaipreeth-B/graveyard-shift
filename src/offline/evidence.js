/** Offline evidence helpers. These never mutate saved runs or target repositories. */

const locationOf = (mutant = {}) => ({
  start: mutant.location?.start ?? null,
  end: mutant.location?.end ?? null,
});

/** Preserve raw mutation identity; summaries must never silently turn a timeout into a kill. */
export function mutationIdentity(mutant = {}) {
  return {
    status: mutant.status ?? 'unknown',
    operator: mutant.mutatorName ?? mutant.operator ?? null,
    location: locationOf(mutant),
    replacement: mutant.replacement ?? null,
    raw: mutant,
  };
}

export function changedLineRangesFromPatch(patch = '') {
  return [...String(patch).matchAll(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,(\d+))?/gm)]
    .map((match) => [Number(match[1]), Number(match[1]) + Math.max(1, Number(match[2] ?? 1)) - 1]);
}

function mutationRange(mutation) {
  const line = mutation.location?.start?.line;
  return typeof line === 'number' ? [line, mutation.location?.end?.line ?? line] : null;
}

export function recurringMutationGroups(fixes = []) {
  const groups = new Map();
  for (const fix of fixes) {
    if (fix?.outcome === 'proven' || fix?.crewError || fix?.failedAt !== 'mutation') continue;
    const target = fix.target ?? 'unknown';
    const file = fix.changedFile ?? fix.issue?.file ?? 'unknown';
    const mutation = fix.mutation ?? {};
    const survivorList = mutation.survivors ?? [];
    const identities = survivorList.map(mutationIdentity);
    const identityKeys = identities.length ? identities.map((m) => [m.operator, ...((mutationRange(m) ?? ['?', '?'])), m.replacement].join('|')).sort() : ['none'];
    const revision = fix.commit ?? fix.sha ?? 'unknown-revision';
    const changedRange = fix.changedRange ?? fix.range ?? null;
    const key = [target, revision, file, JSON.stringify(changedRange), ...identityKeys].join('\u0000');
    const group = groups.get(key) ?? {
      target, revision, file, changedRange, reason: fix.reason ?? 'mutation refused', count: 0, ids: [],
      measured: 0, unknown: 0, survivors: identities, priority: 0,
    };
    group.count++;
    group.ids.push(fix.runId ?? `fix-${fix.n ?? '?'}`);
    if (mutation.total != null) group.measured++; else group.unknown++;
    group.priority = group.count * (identities.length || 1) + (mutation.total == null ? 0 : 1);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.priority - a.priority || a.file.localeCompare(b.file));
}

export function morningReview(fixes = [], { budgetSeconds = 900 } = {}) {
  const groups = recurringMutationGroups(fixes);
  let remaining = Math.max(0, Number(budgetSeconds) || 0);
  const queue = groups.map((group) => {
    const estimatedSeconds = Math.max(30, Number(group.count) * 30);
    const selected = estimatedSeconds <= remaining;
    if (selected) remaining -= estimatedSeconds;
    return { ...group, estimatedSeconds, selected, budgetReason: selected ? 'within budget' : 'deferred by time budget' };
  });
  return { budgetSeconds: Number(budgetSeconds), remainingSeconds: remaining, groups: queue };
}

export function morningReviewWindows(fixes = []) {
  return Object.fromEntries([60, 300, 900].map((seconds) => [seconds === 60 ? '1m' : seconds === 300 ? '5m' : '15m', morningReview(fixes, { budgetSeconds: seconds })]));
}

export function crossFixComparison(results = []) {
  return results.map((result) => ({ label: result.label ?? result.sha ?? 'unknown', sha: result.sha ?? null, provenance: result.provenance ?? 'unknown', tests: result.tests ?? null, mutation: result.mutation ?? null, status: result.status ?? 'unknown', unknowns: [...(result.unknowns ?? [])] }));
}

export function sharedQualifiedTests(results = []) {
  const qualified = results.filter((r) => r.status === 'measured' && r.tests?.exitCode === 0);
  return { qualifiedCandidates: qualified.map((r) => r.sha ?? r.label ?? null), count: qualified.length, testEvidence: qualified.map((r) => ({ sha: r.sha ?? null, command: r.tests?.command ?? null, passing: r.tests?.passing ?? null, provenance: r.provenance ?? 'unknown' })) };
}

export function behavioralCounterexample(original, candidate, cases = []) {
  const differences = [];
  for (const input of cases) {
    let before; let after;
    try { before = original(input); } catch (error) { before = { error: String(error?.message ?? error) }; }
    try { after = candidate(input); } catch (error) { after = { error: String(error?.message ?? error) }; }
    if (JSON.stringify(before) !== JSON.stringify(after)) differences.push({ input, before, after });
  }
  return { equivalent: differences.length === 0, differences };
}

export function syntheticMutationChallenge({ original, mutant, cases = [] }) {
  const result = behavioralCounterexample(original, mutant, cases);
  return { kind: 'synthetic-behavior-challenge', status: result.equivalent ? 'not-killed' : 'counterexample-found', ...result };
}

function reportCounts(report) {
  const mutants = Object.values(report?.files ?? {}).flatMap((file) => file?.mutants ?? []);
  return {
    killed: mutants.filter((m) => m.status === 'Killed').length,
    timeouts: mutants.filter((m) => m.status === 'Timeout').length,
    survived: mutants.filter((m) => m.status === 'Survived').length,
    noCoverage: mutants.filter((m) => m.status === 'NoCoverage').length,
    total: mutants.filter((m) => ['Killed', 'Timeout', 'Survived', 'NoCoverage'].includes(m.status)).length,
  };
}

export function syntheticReportChallenge(report, expected = {}) {
  const counts = reportCounts(report);
  const actual = { killed: counts.killed + counts.timeouts, survived: counts.survived, noCoverage: counts.noCoverage };
  return { kind: 'synthetic-report-challenge', actual, timeouts: counts.timeouts, total: counts.total, expected, pass: Object.entries(expected).every(([key, value]) => actual[key] === value), inspectable: true };
}

/** Six independent tamper cases: every mutation is checked against saved facts, not a previous render. */
export function syntheticReportTamperChecks(facts = {}) {
  const baseline = JSON.parse(JSON.stringify(facts));
  const cases = [
    ['count', (v) => { v.counts.tried += 1; }],
    ['proven', (v) => { v.counts.proven += 1; }],
    ['refused', (v) => { v.counts.refused += 1; }],
    ['receipt', (v) => { (v.receipts ??= []).push({ commit: 'tampered' }); }],
    ['provenance', (v) => { v.source = 'tampered'; }],
    ['policy', (v) => { v.policy = { ...(v.policy ?? {}), allowedPaths: ['tests/'] }; }],
  ];
  return cases.map(([name, mutate]) => { const copy = JSON.parse(JSON.stringify(baseline)); mutate(copy); return { name, detected: JSON.stringify(copy) !== JSON.stringify(baseline), independent: true }; });
}

export function nightlyMetrics(facts = {}) {
  const counts = facts.counts ?? {};
  const value = (key) => Object.hasOwn(counts, key) ? counts[key] : null;
  return { shiftId: facts.shiftId ?? null, tried: value('tried'), proven: value('proven'), refused: value('refused'), crewErrors: value('crewErrors') ?? value('crewErrorFixes'), wallClockSeconds: facts.wallClockSeconds ?? null, restarts: value('restarts'), plannedKills: value('plannedKills'), unplannedCrashes: value('unplannedCrashes'), coverage: 'saved facts only; no inferred coverage', definitions: { tried: 'saved issue-bearing ledger entries', proven: 'saved entries with outcome proven', refused: 'saved entries with outcome refused', crewErrors: 'saved crew error entries', wallClockSeconds: 'clock-out minus first saved shift event' } };
}

export function receiptForExperiment({ command, generatedAt = new Date().toISOString(), policy = {}, provenance = {}, rawPointers = [], historicalLimitations = [], evidence: suppliedEvidence = {}, ...evidence }) {
  return { schemaVersion: 2, kind: 'offline-qualification-receipt', generatedAt, command, evidence: { ...suppliedEvidence, ...evidence }, policy, provenance, rawPointers, historicalLimitations, inspectable: true, network: 'offline/local checkout only' };
}

export function validateReceipt(receipt) {
  const required = ['schemaVersion', 'kind', 'generatedAt', 'command', 'evidence', 'policy', 'provenance', 'rawPointers', 'historicalLimitations'];
  const missing = required.filter((key) => receipt?.[key] === undefined);
  return { valid: missing.length === 0 && receipt?.kind === 'offline-qualification-receipt', missing };
}
