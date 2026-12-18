import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHILD = fileURLToPath(new URL('./run-cases.js', import.meta.url));
const DEFAULT_TIMEOUT_MS = 10000;

/** Encodes a value as JSON-safe data, keeping undefined, NaN, ±Infinity and -0. */
export function encode(value) {
  if (value === undefined) return { $u: true };
  if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) {
    return { $n: Object.is(value, -0) ? '-0' : String(value) };
  }
  if (Array.isArray(value)) return value.map(encode);
  if (value !== null && typeof value === 'object') {
    return { $o: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) };
  }
  return value;
}

/** The inverse of encode(). */
export function decode(data) {
  if (Array.isArray(data)) return data.map(decode);
  if (data !== null && typeof data === 'object') {
    if (data.$u) return undefined;
    if (typeof data.$n === 'string') return data.$n === '-0' ? -0 : Number(data.$n);
    return Object.fromEntries(Object.entries(data.$o ?? {}).map(([k, v]) => [k, decode(v)]));
  }
  return data;
}

/**
 * Runs one judge entry's cases against the module in workspaceDir, in a child node process (fresh module cache).
 * @param {string} workspaceDir
 * @param {{file: string, exportName: string, cases: Array<{args: unknown[], expect?: unknown, throws?: string}>}} entry
 * @returns {Promise<{preserved: boolean, failures: string[]}>}
 */
export function judgeFix(workspaceDir, entry, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const payload = JSON.stringify({
    file: entry.file,
    exportName: entry.exportName,
    cases: entry.cases.map((c) => ({
      args: encode(c.args),
      ...(c.throws ? { throws: c.throws } : { expect: encode(c.expect) }),
    })),
  });
  return new Promise((resolvePromise) => {
    const child = execFile(
      process.execPath, [CHILD, workspaceDir],
      { cwd: workspaceDir, timeout: timeoutMs, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        const line = String(stdout).trim().split('\n').at(-1) ?? '';
        let out = null;
        try {
          out = JSON.parse(line);
        } catch {
          out = null;
        }
        if (!Array.isArray(out?.failures)) {
          const why = err?.killed ? `timed out after ${timeoutMs} ms` : String(stderr || err?.message || 'no output').trim().split('\n')[0];
          resolvePromise({ preserved: false, failures: [`judge could not run: ${why}`] });
          return;
        }
        resolvePromise({ preserved: out.failures.length === 0, failures: out.failures });
      },
    );
    child.stdin.end(payload);
  });
}
