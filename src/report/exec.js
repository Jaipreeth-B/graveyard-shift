import { execFile } from 'node:child_process';

/**
 * Runs a program by absolute path with a timeout. Never rejects: a missing binary, a crash or a timeout comes back
 * as { code: null, error }. A non-zero exit comes back as { code, stdout, stderr }.
 * @param {string} bin
 * @param {string[]} args
 * @param {{timeoutMs?: number, cwd?: string}} [options]
 * @returns {Promise<{code: number|null, stdout: string, stderr: string, error?: string}>}
 */
export function runCommand(bin, args, { timeoutMs = 60000, cwd } = {}) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve({ code: 0, stdout, stderr });
      if (typeof err.code === 'number') return resolve({ code: err.code, stdout, stderr });
      const why = err.killed ? `timed out after ${timeoutMs}ms` : (err.code ?? err.message);
      resolve({ code: null, stdout: stdout ?? '', stderr: stderr ?? '', error: `${bin}: ${why}` });
    });
  });
}
