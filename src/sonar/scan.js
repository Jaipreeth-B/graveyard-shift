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
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('error', reject);
    child.on('close', (code) => resolvePromise({ exitCode: code ?? 1, output }));
  });
}

function parseCeTaskId(text) {
  const match = /^ceTaskId=(.+)$/m.exec(text);
  return match ? match[1].trim() : null;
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

  const reportPath = join(cwd, '.scannerwork', 'report-task.txt');
  await rm(reportPath, { force: true });

  const started = Date.now();
  const { exitCode, output } = await spawnImpl(process.execPath, args, {
    cwd,
    env: { ...process.env, SONAR_TOKEN: token },
  });
  const seconds = Math.round((Date.now() - started) / 100) / 10;

  let ceTaskId = null;
  if (exitCode === 0) {
    try {
      ceTaskId = parseCeTaskId(await readFile(reportPath, 'utf8'));
    } catch {
      ceTaskId = null;
    }
  }

  return {
    ok: exitCode === 0 && Boolean(ceTaskId),
    exitCode,
    ceTaskId,
    seconds,
    logTail: tail(output, token),
  };
}
