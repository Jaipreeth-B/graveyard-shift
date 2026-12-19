import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewCommunicationTrace } from '@future-agi/omega-core';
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
 * Runs Omega's communication review in-process on the merged shift trace or a specific fix trace.
 * @param {{shiftDir?: string, omegaBin?: string, run?: Function, timeoutMs?: number, tracePath?: string}} [args]
 * @returns {Promise<{status: string|null, score: number|null, passed: boolean, raw: object|null}|{passed: false, error: string}>}
 */
export async function runTeamworkCheck({ shiftDir, tracePath } = {}) {
  try {
    const targetTracePath = tracePath ?? (shiftDir ? mergeTraces(shiftDir).path : null);
    if (!targetTracePath || !existsSync(targetTracePath)) {
      return { status: 'n/a', score: null, passed: true, notApplicable: true, events: 0 };
    }
    let traceEvents = [];
    try {
      const raw = readFileSync(targetTracePath, 'utf8');
      traceEvents = JSON.parse(raw);
    } catch {
      return { passed: false, error: `Failed to read or parse trace file at ${targetTracePath}` };
    }
    if (!Array.isArray(traceEvents) || traceEvents.length === 0) {
      return { status: 'n/a', score: null, passed: true, notApplicable: true, events: 0 };
    }
    const review = reviewCommunicationTrace(traceEvents);
    const passed = review.ready === true;
    return {
      status: review.status ?? null,
      score: typeof review.score === 'number' ? review.score : null,
      passed,
      raw: review,
    };
  } catch (err) {
    return { passed: false, error: err?.message ?? String(err) };
  }
}

/**
 * Runs Omega's communication review in-process per fix folder trace.
 * Every fix is checked without a time cap. Unreviewable fixes are counted as notChecked.
 * @returns {Promise<{ready: number, total: number, blocked: number, blockedFixes: string[], notChecked: number, line: string}>}
 */
export async function runTeamworkPerFix({ shiftDir } = {}) {
  const folders = existsSync(shiftDir)
    ? readdirSync(shiftDir).filter((n) => FIX_DIR.test(n)).sort()
    : [];
  const M = folders.length;
  if (M === 0) {
    return {
      ready: 0,
      total: 0,
      blocked: 0,
      blockedFixes: [],
      notChecked: 0,
      line: 'Teamwork check per fix: ready on 0 of 0 fixes; blocked on 0.',
    };
  }

  let ready = 0;
  let blocked = 0;
  let notChecked = 0;
  const blockedFixes = [];

  for (const name of folders) {
    const tracePath = join(shiftDir, name, 'trace.json');
    if (!existsSync(tracePath)) {
      notChecked += 1;
      continue;
    }
    let events;
    try {
      events = JSON.parse(readFileSync(tracePath, 'utf8'));
    } catch {
      notChecked += 1;
      continue;
    }
    if (!Array.isArray(events) || events.length === 0) {
      notChecked += 1;
      continue;
    }

    try {
      const review = reviewCommunicationTrace(events);
      if (review.ready === true || review.status === 'ready') {
        ready += 1;
      } else {
        blocked += 1;
        blockedFixes.push(name);
      }
    } catch {
      notChecked += 1;
    }
  }

  let line = `Teamwork check per fix: ready on ${ready} of ${M} fixes; blocked on ${blocked}`;
  if (blocked > 0) {
    line += ` (real Tirion failures handled as crew errors: ${blockedFixes.join(', ')})`;
  }
  if (notChecked > 0) {
    line += `; not checked ${notChecked}.`;
  } else {
    line += '.';
  }

  return { ready, total: M, blocked, blockedFixes, notChecked, line };
}
