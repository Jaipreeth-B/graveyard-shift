import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runScan } from '../src/sonar/scan.js';

const TOKEN = 'squ_scan_secret_456';

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'gs-scan-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const baseOpts = (cwd, spawnImpl) => ({
  cwd,
  host: 'https://sonarcloud.io',
  organization: 'org',
  projectKey: 'proj',
  branch: 'night-shift/fix-1',
  token: TOKEN,
  spawnImpl,
  scannerBin: '/fake/bin/sonar-scanner.js',
});

test('runScan passes args, keeps the token in env only and parses ceTaskId', async () => {
  await withTempDir(async (cwd) => {
    const reportDir = join(cwd, '.scannerwork');
    await mkdir(reportDir);
    await writeFile(join(reportDir, 'report-task.txt'), 'ceTaskId=STALE\n');
    const calls = [];
    const spawnImpl = async (command, args, options) => {
      calls.push({ command, args, options });
      // the stale report must be gone before the scanner runs
      await assert.rejects(access(join(reportDir, 'report-task.txt')));
      await writeFile(join(reportDir, 'report-task.txt'),
        'projectKey=proj\nceTaskId=AYx-123\nceTaskUrl=https://x/api/ce/task?id=AYx-123\n');
      const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
      lines.push(`token was ${TOKEN}`);
      return { exitCode: 0, output: lines.join('\n') + '\n' };
    };
    const res = await runScan({ ...baseOpts(cwd, spawnImpl), referenceBranch: 'master' });
    assert.equal(calls.length, 1);
    const { command, args, options } = calls[0];
    assert.equal(command, process.execPath);
    assert.deepEqual(args, [
      '/fake/bin/sonar-scanner.js',
      '-Dsonar.host.url=https://sonarcloud.io',
      '-Dsonar.organization=org',
      '-Dsonar.projectKey=proj',
      '-Dsonar.sources=src',
      '-Dsonar.tests=test',
      '-Dsonar.javascript.lcov.reportPaths=coverage/lcov.info',
      '-Dsonar.branch.name=night-shift/fix-1',
      '-Dsonar.newCode.referenceBranch=master',
    ]);
    assert.ok(args.every((a) => !a.includes(TOKEN)));
    assert.equal(options.cwd, cwd);
    assert.equal(options.env.SONAR_TOKEN, TOKEN);
    assert.equal(res.ok, true);
    assert.equal(res.exitCode, 0);
    assert.equal(res.ceTaskId, 'AYx-123');
    assert.equal(typeof res.seconds, 'number');
    const tailLines = res.logTail.split('\n');
    assert.equal(tailLines.length, 20);
    assert.equal(tailLines.at(-1), 'token was ***');
    assert.ok(!res.logTail.includes(TOKEN));
  });
});

test('runScan omits referenceBranch and reports failure exit codes', async () => {
  await withTempDir(async (cwd) => {
    let seenArgs;
    const spawnImpl = async (_cmd, args) => {
      seenArgs = args;
      return { exitCode: 2, output: 'ERROR boom' };
    };
    const res = await runScan(baseOpts(cwd, spawnImpl));
    assert.ok(!seenArgs.some((a) => a.startsWith('-Dsonar.newCode.referenceBranch')));
    assert.deepEqual(
      { ok: res.ok, exitCode: res.exitCode, ceTaskId: res.ceTaskId, logTail: res.logTail },
      { ok: false, exitCode: 2, ceTaskId: null, logTail: 'ERROR boom' },
    );
  });
});

test('runScan with pullRequest passes pull-request args instead of the branch name', async () => {
  await withTempDir(async (cwd) => {
    let seenArgs;
    const spawnImpl = async (_cmd, args) => {
      seenArgs = args;
      return { exitCode: 1, output: '' };
    };
    await runScan({
      ...baseOpts(cwd, spawnImpl),
      branch: undefined,
      pullRequest: { key: 'uWy1M4ME', branch: 'night-shift/fix-uWy1M4ME', base: 'staging' },
    });
    assert.deepEqual(seenArgs.slice(7), [
      '-Dsonar.pullrequest.key=uWy1M4ME',
      '-Dsonar.pullrequest.branch=night-shift/fix-uWy1M4ME',
      '-Dsonar.pullrequest.base=staging',
    ]);
    assert.ok(!seenArgs.some((a) => a.startsWith('-Dsonar.branch.name')));
    assert.ok(!seenArgs.some((a) => a.startsWith('-Dsonar.newCode.referenceBranch')));
  });
});

test('runScan defaults to the real @sonar/scan bin script', async () => {
  const require = createRequire(import.meta.url);
  const pkg = require('@sonar/scan/package.json');
  const binEntry = typeof pkg.bin === 'string' ? pkg.bin : Object.values(pkg.bin)[0];
  await withTempDir(async (cwd) => {
    let seenArgs;
    const spawnImpl = async (_cmd, args) => {
      seenArgs = args;
      return { exitCode: 1, output: '' };
    };
    const { scannerBin, ...opts } = baseOpts(cwd, spawnImpl);
    await runScan(opts);
    const bin = seenArgs[0];
    assert.ok(bin.replaceAll('\\', '/').endsWith(binEntry.replace(/^\.\//, '')), bin);
    assert.ok(existsSync(bin), bin);
  });
});

test('runScan without a report file yields no ceTaskId', async () => {
  await withTempDir(async (cwd) => {
    const res = await runScan(baseOpts(cwd, async () => ({ exitCode: 0, output: '' })));
    assert.equal(res.ok, false);
    assert.equal(res.ceTaskId, null);
  });
});
