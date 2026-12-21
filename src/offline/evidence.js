/** Offline evidence helpers. These never mutate saved runs or target repositories. */

export function recurringMutationGroups(fixes = []) {
  const groups = new Map();
  for (const fix of fixes) {
    if (fix?.outcome === 'proven' || fix?.crewError || fix?.failedAt !== 'mutation') continue;
    const target = fix.target ?? 'unknown';
    const file = fix.changedFile ?? fix.issue?.file ?? 'unknown';
    const mutation = fix.mutation ?? {};
    const key = [target, file, mutation.killed ?? '?', mutation.total ?? '?', fix.reason ?? ''].join('\u0000');
    const group = groups.get(key) ?? { target, file, reason: fix.reason ?? 'mutation refused', count: 0, ids: [], measured: 0, unknown: 0 };
    group.count++;
    group.ids.push(fix.runId ?? `fix-${fix.n ?? '?'}`);
    if (mutation.total != null) group.measured++;
    else group.unknown++;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.file.localeCompare(b.file));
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

export function crossFixComparison(results = []) {
  return results.map((result) => ({
    label: result.label ?? result.sha ?? 'unknown',
    sha: result.sha ?? null,
    provenance: result.provenance ?? 'unknown',
    tests: result.tests ?? null,
    mutation: result.mutation ?? null,
    status: result.status ?? 'unknown',
    unknowns: [...(result.unknowns ?? [])],
  }));
}

export function behavioralCounterexample(original, candidate, cases = []) {
  const differences = [];
  for (const input of cases) {
    let before;
    let after;
    try { before = original(input); } catch (error) { before = { error: String(error?.message ?? error) }; }
    try { after = candidate(input); } catch (error) { after = { error: String(error?.message ?? error) }; }
    if (JSON.stringify(before) !== JSON.stringify(after)) differences.push({ input, before, after });
  }
  return { equivalent: differences.length === 0, differences };
}

export function syntheticMutationChallenge({ original, mutant, cases = [] }) {
  const result = behavioralCounterexample(original, mutant, cases);
  return {
    kind: 'synthetic-behavior-challenge',
    status: result.equivalent ? 'not-killed' : 'counterexample-found',
    ...result,
  };
}

export function syntheticReportChallenge(report, expected = {}) {
  const statuses = Object.values(report?.files ?? {}).flatMap((file) => file?.mutants ?? []).map((mutant) => mutant.status);
  const actual = { killed: statuses.filter((status) => status === 'Killed' || status === 'Timeout').length, survived: statuses.filter((status) => status === 'Survived').length, noCoverage: statuses.filter((status) => status === 'NoCoverage').length };
  return { kind: 'synthetic-report-challenge', actual, expected, pass: Object.entries(expected).every(([key, value]) => actual[key] === value), inspectable: true };
}

export function nightlyMetrics(facts = {}) {
  const counts = facts.counts ?? {};
  return { shiftId: facts.shiftId ?? null, tried: counts.tried ?? 0, proven: counts.proven ?? 0, refused: counts.refused ?? 0, crewErrors: counts.crewErrors ?? 0, wallClockSeconds: facts.wallClockSeconds ?? null, coverage: 'saved facts only; no inferred coverage' };
}

export function receiptForExperiment({ command, generatedAt = new Date().toISOString(), ...evidence }) {
  return {
    schemaVersion: 1,
    kind: 'offline-qualification-receipt',
    generatedAt,
    command,
    evidence,
    inspectable: true,
    network: 'offline/local checkout only',
  };
}
