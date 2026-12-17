import { existsSync, mkdirSync, readFileSync, renameSync, appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IST_OFFSET_MS = 330 * 60 * 1000;
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** ISO time in India Standard Time, e.g. 2026-12-18T01:30:00.000+05:30. */
export function istIso(date = new Date()) {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().replace('Z', '+05:30');
}

/** A run id from IST time, e.g. 2026-12-18T0130-one-fix. */
export function makeRunId(date = new Date(), name = 'one-fix') {
  const minute = istIso(date).slice(0, 16).replace(':', '');
  return `${minute}-${name}`;
}

/** Throws unless the run id is a plain folder name (no slashes, no leading dot). */
export function assertRunId(runId) {
  if (typeof runId !== 'string' || !RUN_ID_PATTERN.test(runId)) {
    throw new Error(`Invalid run id: ${JSON.stringify(runId)}`);
  }
  return runId;
}

function redactAll(text, secrets) {
  let out = text;
  for (const s of secrets) {
    if (s) out = out.split(s).join('***');
  }
  return out;
}

/**
 * Helpers for one run folder <runsDir>/<runId>/.
 * Every file written here has each secret replaced by ***.
 * @param {{runsDir: string, runId: string, now?: () => Date, secrets?: string[],
 *   onLog?: (entry: object) => void}} options
 */
export function openRunDir({ runsDir, runId, now = () => new Date(), secrets = [], onLog }) {
  const dir = join(runsDir, assertRunId(runId));
  const paths = {
    dir,
    state: join(dir, 'state.json'),
    log: join(dir, 'log.jsonl'),
    checkpoint: join(dir, 'checkpoint.json'),
    trace: join(dir, 'trace.json'),
    done: join(dir, 'done.json'),
    journal: join(dir, 'journal'),
  };
  const clean = (text) => redactAll(text, secrets);
  const ensureDir = () => mkdirSync(dir, { recursive: true });

  function readJson(path, fallback) {
    if (!existsSync(path)) return fallback;
    return JSON.parse(readFileSync(path, 'utf8'));
  }

  function writeJsonAtomic(path, value) {
    ensureDir();
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, `${clean(JSON.stringify(value, null, 2))}\n`);
    renameSync(tmp, path);
  }

  function readState() {
    return readJson(paths.state, { runId, steps: {} });
  }

  return {
    runId,
    paths,

    readState,

    /** Records one step's result in state.json (atomic). */
    saveStep(step, result) {
      const state = readState();
      state.steps = { ...state.steps, [step]: result };
      state.updatedAt = istIso(now());
      writeJsonAtomic(paths.state, state);
      return state;
    },

    /** Appends one line to log.jsonl and passes the entry to onLog. */
    log(role, event, message, details = {}) {
      ensureDir();
      const entry = JSON.parse(clean(JSON.stringify({ at: istIso(now()), role, event, message, ...details })));
      appendFileSync(paths.log, `${JSON.stringify(entry)}\n`);
      onLog?.(entry);
      return entry;
    },

    readLog() {
      if (!existsSync(paths.log)) return [];
      return readFileSync(paths.log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    },

    readCheckpoint() {
      return readJson(paths.checkpoint, null);
    },

    writeCheckpoint({ workflowRunId, checkpoint }) {
      writeJsonAtomic(paths.checkpoint, { workflowRunId, checkpoint });
    },

    readTrace() {
      return readJson(paths.trace, []);
    },

    /** Appends trace events to trace.json (read, push, atomic write). */
    appendTrace(events) {
      const trace = readJson(paths.trace, []);
      trace.push(...events);
      writeJsonAtomic(paths.trace, trace);
      return trace.length;
    },

    isDone() {
      return existsSync(paths.done);
    },

    readDone() {
      return readJson(paths.done, null);
    },

    writeDone(summary) {
      writeJsonAtomic(paths.done, { runId, finishedAt: istIso(now()), ...summary });
    },
  };
}

/**
 * Converts an Omega agent interaction event into Omega's trace-file event shape.
 * { id, kind, timestamp, ...data } -> { id, kind, timestamp, traceId: runId, runId, data }
 */
export function interactionToTraceEvent(event, runId) {
  const { id, kind, timestamp, ...data } = event;
  return { id, kind, timestamp, traceId: runId, runId, data };
}
