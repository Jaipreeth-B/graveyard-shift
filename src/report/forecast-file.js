import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const VERDICTS = new Set(['provable', 'weak', 'impossible']);

function validIssue(issue) {
  return issue && VERDICTS.has(issue.verdict) && typeof issue.rule === 'string' && typeof issue.file === 'string' && Number.isInteger(issue.line) && Array.isArray(issue.range) && issue.range.length === 2 && issue.changedLine && Number.isFinite(issue.changedLine.killed) && Number.isFinite(issue.changedLine.total) && issue.function && Number.isFinite(issue.function.killed) && Number.isFinite(issue.function.total) && typeof issue.reason === 'string';
}

/** Read and validate the optional shift forecast. Invalid forecasts are deliberately ignored. */
export function readForecastFile(shiftDir) {
  const path = join(shiftDir, 'forecast.json');
  if (!existsSync(path)) return null;
  try {
    const forecast = JSON.parse(readFileSync(path, 'utf8'));
    if (forecast?.version !== 1 || typeof forecast.measuredAt !== 'string' || !Number.isFinite(forecast.minMutationScore) || !forecast.targets || Array.isArray(forecast.targets)) return null;
    const targets = [];
    for (const [name, target] of Object.entries(forecast.targets)) {
      if (!target || typeof target !== 'object' || typeof target.sourceRevision !== 'string' || !target.issues || Array.isArray(target.issues)) return null;
      for (const issue of Object.values(target.issues)) if (!validIssue(issue)) return null;
      targets.push({ name, sourceRevision: target.sourceRevision, issues: target.issues });
    }
    return { version: 1, measuredAt: forecast.measuredAt, minMutationScore: forecast.minMutationScore, targets };
  } catch {
    return null;
  }
}
