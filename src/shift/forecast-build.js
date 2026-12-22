import { summarizeChangedLineMutants } from '../crew/prover.js';

const KILLED = new Set(['Killed', 'Timeout']);
const RETRY_BEFORE = Date.parse('2026-12-19T23:09:25+05:30');

function countedMutants(report, file, range) {
  const counts = { killed: 0, survived: 0, noCoverage: 0, total: 0 };
  const wanted = String(file ?? '').replaceAll('\\', '/').replace(/^\.\/+/, '');
  for (const [path, entry] of Object.entries(report?.files ?? {})) {
    const normalized = String(path ?? '').replaceAll('\\', '/').replace(/^\.\/+/, '');
    if (normalized !== wanted) continue;
    for (const mutant of entry?.mutants ?? []) {
      const start = mutant.location?.start?.line;
      const end = mutant.location?.end?.line ?? start;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < range[0] || end > range[1]) continue;
      if (KILLED.has(mutant.status)) counts.killed++;
      else if (mutant.status === 'Survived') counts.survived++;
      else if (mutant.status === 'NoCoverage') counts.noCoverage++;
      else continue;
      counts.total++;
    }
  }
  counts.score = counts.total ? counts.killed / counts.total : null;
  return counts;
}

/**
 * Predicts the Prover's mutation verdict for one issue from a Stryker report.
 * The checks intentionally have the same ordering as runMutation in prover.js.
 */
export function issueVerdict({ report, file, line, range, minScore = 0.8 }) {
  const changedLine = summarizeChangedLineMutants(report, { file, changedRange: [line, line] });
  const functionCounts = countedMutants(report, file, range);
  let verdict;
  let reason;
  if (changedLine.total === 0) {
    verdict = 'impossible';
    reason = 'no mutants on the issue line';
  } else if (changedLine.noCoverage > 0 || changedLine.survived > 0) {
    verdict = 'weak';
    reason = changedLine.noCoverage > 0 ? 'a mutant on the issue line has no test coverage' : 'a mutant on the issue line survived';
  } else if (functionCounts.total === 0 || functionCounts.score < minScore) {
    verdict = 'weak';
    reason = functionCounts.total === 0
      ? 'no mutants in the enclosing mutation range'
      : `mutation score ${functionCounts.score.toFixed(2)} below ${minScore}`;
  } else {
    verdict = 'provable';
    reason = 'issue line mutants are killed and the mutation score meets the minimum';
  }
  return { verdict, reason, changedLine, function: functionCounts };
}

/** Returns why a historical refusal is worth retrying, or null. */
export function retryReason(refusal) {
  if (!refusal || !/^issue \S+ is still present in /.test(String(refusal.reason ?? ''))) return null;
  const refusedAt = Date.parse(String(refusal.refusedAt ?? ''));
  if (!Number.isFinite(refusedAt) || refusedAt >= RETRY_BEFORE) return null;
  return 'old issue check refusal predates the multi-finding fix';
}

export { countedMutants };

export const FORECAST_RETRY_CUTOFF = '2026-12-19T23:09:25+05:30';
