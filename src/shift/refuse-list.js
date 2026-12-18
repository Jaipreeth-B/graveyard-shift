import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { istIso } from '../run/run-dir.js';

/** Reads a JSON file, or returns `fallback` when it does not exist. */
export function readJsonFile(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Writes a JSON file atomically: a tmp file in the same folder, then rename over the target. */
export function writeJsonFileAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

/** The refuse-list path, shared by every shift: <runsDir>/refuse-list.json. */
export function refuseListPath(runsDir) {
  return join(runsDir, 'refuse-list.json');
}

/** @returns {{issues: Record<string, {rule: string, file: string, line: number, reason: string,
 *   failedAt: string|null, refusedAt: string, shiftId: string, fix: string}>}} */
export function readRefuseList(runsDir) {
  const data = readJsonFile(refuseListPath(runsDir), null);
  return { issues: { ...(data?.issues ?? {}) } };
}

/**
 * Adds (or replaces) one refused issue, stamped refusedAt in IST. Atomic write (tmp + rename).
 * @param {string} runsDir
 * @param {string} issueKey
 * @param {{rule?: string, file?: string, line?: number, reason: string, failedAt?: string|null,
 *   shiftId: string, fix: string}} entry
 * @param {() => Date} [now]
 */
export function addRefusal(runsDir, issueKey, entry, now = () => new Date()) {
  if (typeof issueKey !== 'string' || !issueKey) throw new Error('addRefusal needs an issue key');
  const list = readRefuseList(runsDir);
  const { rule = null, file = null, line = null, reason, failedAt = null, shiftId, fix } = entry;
  list.issues[issueKey] = { rule, file, line, reason, failedAt, refusedAt: istIso(now()), shiftId, fix };
  writeJsonFileAtomic(refuseListPath(runsDir), list);
  return list;
}

/** The keys of every refused issue. */
export function refusedKeys(runsDir) {
  return Object.keys(readRefuseList(runsDir).issues);
}
