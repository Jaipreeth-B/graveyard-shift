import { spawn } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const LOG_TAIL_LINES = 20;

/**
 * Resolves the absolute path of the @sonar/scan CLI script from its package.json "bin" field.
 * @returns {string}
 */
export function resolveScannerBin() {
  const pkgPath = require.resolve('@sonar/scan/package.json');
  const pkg = require(pkgPath);
  const bin = typeof pkg.bin === 'string' ? pkg.bin : Object.values(pkg.bin ?? {})[0];
  if (!bin) {
    throw new Error('@sonar/scan package.json has no "bin" entry');
  }
  return resolve(dirname(pkgPath), bin);
}

/**
 * Default process runner: spawns the command and resolves on close with exit code and output.
 * @returns {Promise<{exitCode: number, output: string}>}
 */
function defaultSpawn(command, args, options) {
  return new Promise((resolvePromise, reject) => {
    let output = '';
    let timer = null;
    let timedOut = false;
    let settled = false;

    const done = (exitCode, extra = '') => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolvePromise({ exitCode, output: output + extra });
    };

    let child;
    try {
      child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      done(127, String(err?.message ?? err));
      return;
    }

    if (typeof options?.timeoutMs === 'number' && options.timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        try { child.kill('SIGKILL'); } catch {}
        const secs = Math.round(options.timeoutMs / 1000);
        done(124, `\ntimed out after ${secs} s`);
      }, options.timeoutMs);
    }

    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('error', (err) => done(127, String(err?.message ?? err)));
    child.on('close', (code) => {
      if (timedOut) return;
      done(code ?? 1);
    });
  });
}

function parseReportTask(text) {
  const fields = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = /^([^=]+)=(.*)$/.exec(line);
    if (match) fields[match[1].trim()] = match[2].trim();
  }
  return fields;
}

function tail(output, token) {
  let text = String(output ?? '');
  if (token) text = text.split(token).join('***');
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines.slice(-LOG_TAIL_LINES).join('\n');
}

/**
 * Runs the SonarQube scanner (@sonar/scan) on a target repository.
 * The token is passed only in the child's environment as SONAR_TOKEN.
 * With `pullRequest: { key, branch, base }` it runs a pull-request analysis instead of a branch analysis.
 * `spawnImpl(command, args, { cwd, env })` must resolve to { exitCode, output }.
 */
export async function runScan({
  cwd,
  host,
  organization,
  projectKey,
  branch,
  pullRequest,
  referenceBranch,
  token,
  sources = 'src',
  tests = 'test',
  lcovPath = 'coverage/lcov.info',
  spawnImpl = defaultSpawn,
  scannerBin,
  timeoutMs,
  commit,
}) {
  const bin = scannerBin ?? resolveScannerBin();
  const args = [
    bin,
    `-Dsonar.host.url=${host}`,
    `-Dsonar.organization=${organization}`,
    `-Dsonar.projectKey=${projectKey}`,
    `-Dsonar.sources=${sources}`,
    `-Dsonar.tests=${tests}`,
    `-Dsonar.javascript.lcov.reportPaths=${lcovPath}`,
  ];
  if (pullRequest) {
    args.push(
      `-Dsonar.pullrequest.key=${pullRequest.key}`,
      `-Dsonar.pullrequest.branch=${pullRequest.branch}`,
      `-Dsonar.pullrequest.base=${pullRequest.base}`,
    );
  } else {
    args.push(`-Dsonar.branch.name=${branch}`);
  }
  if (referenceBranch) {
    args.push(`-Dsonar.newCode.referenceBranch=${referenceBranch}`);
  }
  if (commit) args.push(`-Dsonar.scm.revision=${commit}`);

  const reportPath = join(cwd, '.scannerwork', 'report-task.txt');
  await rm(reportPath, { force: true });

  const started = Date.now();
  const { exitCode, output } = await spawnImpl(process.execPath, args, {
    cwd,
    env: { ...process.env, SONAR_TOKEN: token },
    ...(timeoutMs ? { timeoutMs } : {}),
  });
  const seconds = Math.round((Date.now() - started) / 100) / 10;

  let reportTask = null;
  if (exitCode === 0) {
    try {
      reportTask = parseReportTask(await readFile(reportPath, 'utf8'));
    } catch {
      reportTask = null;
    }
  }
  const ceTaskId = reportTask?.ceTaskId ?? null;

  return {
    ok: exitCode === 0 && Boolean(ceTaskId),
    exitCode,
    ceTaskId,
    reportTask,
    candidateSha: commit ?? null,
    seconds,
    logTail: tail(output, token),
  };
}
