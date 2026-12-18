import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCommand } from './exec.js';
import { writeAtomicDurable } from '../run/run-dir.js';

const FIX_DIR = /^fix-\d+$/;
export const TEAMWORK_TIMEOUT_MS = 60000;

/**
 * Writes <shift>/trace.json with every fix's trace events: fix folders in order, events in their saved order,
 * each event id kept once.
 * @returns {{path: string, events: number}}
 */
export function mergeTraces(shiftDir) {
  const seen = new Set();
  const events = [];
  const folders = existsSync(shiftDir) ? readdirSync(shiftDir).filter((n) => FIX_DIR.test(n)).sort() : [];
  for (const name of folders) {
    const path = join(shiftDir, name, 'trace.json');
    if (!existsSync(path)) continue;
    let trace;
    try {
      trace = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      continue;
    }
    for (const event of Array.isArray(trace) ? trace : []) {
      const id = event?.id;
      if (id !== undefined && seen.has(id)) continue;
      if (id !== undefined) seen.add(id);
      events.push(event);
    }
  }
  const out = join(shiftDir, 'trace.json');
  writeAtomicDurable(out, `${JSON.stringify(events, null, 2)}\n`);
  return { path: out, events: events.length };
}

/**
 * Runs Omega's communication review on the merged shift trace:
 * `omega trace communication-review --trace-file <trace> --check --json`, the binary by absolute path.
 * Never throws: a missing binary, a crash, a timeout or unreadable output gives { passed: false, error }.
 * @param {{shiftDir: string, omegaBin: string, run?: Function, timeoutMs?: number, tracePath?: string}} args
 *   run(bin, args, {timeoutMs}) -> Promise<{code, stdout, stderr, error?}> (default: runCommand).
 * @returns {Promise<{status: string|null, score: number|null, passed: boolean, raw: object|null}|{passed: false, error: string}>}
 */
export async function runTeamworkCheck({ shiftDir, omegaBin, run = runCommand, timeoutMs = TEAMWORK_TIMEOUT_MS, tracePath }) {
  try {
    const traceRes = tracePath
      ? { path: tracePath, events: (existsSync(tracePath) ? (JSON.parse(readFileSync(tracePath, 'utf8'))?.length ?? 0) : 0) }
      : mergeTraces(shiftDir);
    if (traceRes.events === 0) {
      return { status: 'n/a', score: null, passed: true, notApplicable: true, events: 0 };
    }
    const trace = traceRes.path;
    if (!omegaBin || !existsSync(omegaBin)) return { passed: false, error: `omega binary not found at ${omegaBin}` };
    const r = await run(omegaBin, ['trace', 'communication-review', '--trace-file', trace, '--check', '--json'], { timeoutMs });
    if (r.code === null || r.code === undefined) return { passed: false, error: r.error ?? 'omega did not run' };
    let raw;
    try {
      raw = JSON.parse(r.stdout);
    } catch {
      return { passed: false, error: `omega exited ${r.code} without JSON output${r.stderr ? `: ${r.stderr.trim().slice(0, 200)}` : ''}` };
    }
    const review = raw?.review ?? raw ?? {};
    return {
      status: review.status ?? null,
      score: typeof review.score === 'number' ? review.score : null,
      passed: r.code === 0,
      raw,
    };
  } catch (err) {
    return { passed: false, error: err?.message ?? String(err) };
  }
}
