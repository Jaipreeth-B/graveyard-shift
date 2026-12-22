import { existsSync, readFileSync } from 'node:fs';

const VERDICTS = new Set(['provable', 'weak', 'impossible']);

/** Load a version-1 forecast. Missing files are intentionally indistinguishable from no forecast. */
export function loadForecast(path) {
  if (!existsSync(path)) return null;
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    if (!value || value.version !== 1 || !value.targets || typeof value.targets !== 'object') {
      return { forecast: null, reason: 'forecast is not version 1' };
    }
    return { forecast: value };
  } catch (error) {
    return { forecast: null, reason: `forecast is unreadable: ${error?.message ?? error}` };
  }
}

function targetIssues(forecast, targetName) {
  const issues = forecast?.targets?.[targetName]?.issues;
  return issues && typeof issues === 'object' ? issues : {};
}

export function excludedKeys(forecast, targetName, pass = 1) {
  const excluded = new Set();
  for (const [key, issue] of Object.entries(targetIssues(forecast, targetName))) {
    if (VERDICTS.has(issue?.verdict) && (issue.verdict === 'impossible' || (pass === 1 && issue.verdict === 'weak'))) {
      excluded.add(key);
    }
  }
  return [...excluded];
}

export function retryKeys(forecast, targetName) {
  return Object.entries(targetIssues(forecast, targetName))
    .filter(([, issue]) => issue?.verdict === 'provable' && typeof issue.retry === 'string' && issue.retry.trim())
    .map(([key]) => key);
}
