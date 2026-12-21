import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runPreflight, formatHuman } from '../bin/preflight.js';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'preflight-'));
  const target = join(root, 'mathjs');
  await mkdir(join(target, '.git'), { recursive: true });
  await mkdir(join(target, 'node_modules', '.bin'), { recursive: true });
  await mkdir(join(root, 'tools', 'math-mutation', 'node_modules'), { recursive: true });
  await writeFile(join(target, 'package.json'), '{}');
  await writeFile(join(target, 'node_modules', '.bin', 'mocha'), '');
  await chmod(join(target, 'node_modules', '.bin', 'mocha'), 0o755);
  await writeFile(join(root, 'stryker.json'), '{}');
  const queuePath = join(root, 'queue.json');
  await writeFile(queuePath, JSON.stringify([{ name: 'mathjs', repo: 'owner/mathjs', open: 65, eligible: 60, sha: 'abc', stagingBranch: 'night-shift/staging' }]));
  return { root, target, queuePath };
}

function commands({ dirty = '', branch = 'night-shift/staging', sha = 'abc', origin = 'https://github.com/owner/mathjs.git' } = {}) {
  return async (file, args) => {
    if (args[0] === 'command') return { stdout: '/usr/bin/' + args[1] };
    if (args[0] === 'status') return { stdout: dirty };
    if (args[0] === 'branch') return { stdout: branch };
    if (args[0] === 'rev-parse') return { stdout: sha };
    if (args[0] === 'remote') return { stdout: origin };
    return { stdout: '' };
  };
}

test('preflight is read-only, derives snapshot breakdown, and passes a complete fixture', async () => {
  const f = await fixture();
  try {
    const report = await runPreflight({
      repoRoot: f.root,
      queuePath: f.queuePath,
      env: { HOME: f.root, SONAR_TOKEN: 'present' },
      config: {
        gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'missing-token'),
        tirionProviderProfile: 'codex-work', tirionModel: 'gpt-5.6-luna',
        tirionFallbackProfile: 'openai-codex', tirionFallbackModel: 'gpt-5.6-luna',
        targets: [{ name: 'mathjs', key: 'mathjs', repo: 'owner/mathjs', dir: f.target, stagingBranch: 'night-shift/staging', strykerConfigPath: join(f.root, 'stryker.json'), testCommand: ['node_modules/.bin/mocha'] }],
      },
      runCommand: commands(),
    });
    assert.equal(report.ok, true);
    assert.equal(report.snapshot.eligible, 60);
    assert.match(formatHuman(report), /snapshot mathjs: 60 eligible \/ 65 open/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight warns about a stale queue snapshot without blocking an otherwise correct checkout', async () => {
  const f = await fixture();
  try {
    const report = await runPreflight({
      repoRoot: f.root,
      queuePath: f.queuePath,
      env: { HOME: f.root, SONAR_TOKEN: 'present' },
      config: {
        gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'missing-token'),
        tirionProviderProfile: 'codex-work', tirionModel: 'gpt-5.6-luna',
        tirionFallbackProfile: 'openai-codex', tirionFallbackModel: 'gpt-5.6-luna',
        targets: [{ name: 'mathjs', key: 'mathjs', repo: 'owner/mathjs', dir: f.target, stagingBranch: 'night-shift/staging', strykerConfigPath: join(f.root, 'stryker.json'), testCommand: ['node_modules/.bin/mocha'] }],
      },
      runCommand: commands({ sha: 'new-sha' }),
    });
    assert.equal(report.ok, true);
    assert.equal(report.results.some((result) => result.kind === 'stale' && result.blocker), false);
    assert.match(report.results.map((result) => result.message).join('\\n'), /saved queue SHA abc differs from local new-sha/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight accepts explicitly configured profiles and still enforces the primary model and branch', async () => {
  const f = await fixture();
  try {
    const report = await runPreflight({
      repoRoot: f.root, queuePath: join(f.root, 'no-queue.json'), env: { HOME: f.root, SONAR_TOKEN: 'present' },
      config: { gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'none'), tirionProviderProfile: 'openai-codex', tirionModel: 'wrong-model', tirionFallbackProfile: 'codex-work', tirionFallbackModel: 'gpt-5.6-luna', targets: [{ name: 'mathjs', repo: 'owner/mathjs', dir: f.target, stagingBranch: 'night-shift/staging', strykerConfigPath: join(f.root, 'stryker.json'), testCommand: ['node_modules/.bin/mocha'] }] },
      runCommand: commands({ branch: 'other' }),
    });
    const messages = report.results.map((result) => result.message).join('\\n');
    assert.equal(report.ok, false);
    assert.match(messages, /required local readiness model gpt-5\.6-luna/);
    assert.doesNotMatch(messages, /not the local/);
    assert.match(messages, /configured staging branch/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight blocks missing, malformed, non-GitHub, and mismatched origins without exposing URLs', async () => {
  const f = await fixture();
  try {
    for (const origin of ['', 'not-a-url', 'https://gitlab.com/owner/mathjs.git', 'https://github.com/other/repo.git']) {
      const report = await runPreflight({
        repoRoot: f.root, queuePath: f.queuePath, env: { HOME: f.root, SONAR_TOKEN: 'present' },
        config: { gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'none'), tirionProviderProfile: 'codex-work', tirionModel: 'gpt-5.6-luna', tirionFallbackProfile: 'openai-codex', tirionFallbackModel: 'gpt-5.6-luna', targets: [{ name: 'mathjs', repo: 'owner/mathjs', dir: f.target, strykerConfigPath: join(f.root, 'stryker.json'), testCommand: ['node_modules/.bin/mocha'] }] },
        runCommand: commands({ origin }),
      });
      assert.equal(report.ok, false);
      assert.match(report.results.map((result) => result.message).join('\\n'), /origin is missing, malformed, or does not match/);
      assert.doesNotMatch(JSON.stringify(report), /gitlab|other\/repo/);
    }
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight accepts GitHub HTTPS and SSH origins', async () => {
  const f = await fixture();
  try {
    for (const origin of ['https://github.com/owner/mathjs.git', 'git@github.com:owner/mathjs.git', 'ssh://git@github.com/owner/mathjs.git']) {
      const report = await runPreflight({
        repoRoot: f.root, queuePath: f.queuePath, env: { HOME: f.root, SONAR_TOKEN: 'present' },
        config: { gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'none'), tirionProviderProfile: 'codex-work', tirionModel: 'gpt-5.6-luna', tirionFallbackProfile: 'openai-codex', tirionFallbackModel: 'gpt-5.6-luna', targets: [{ name: 'mathjs', repo: 'owner/mathjs', dir: f.target, strykerConfigPath: join(f.root, 'stryker.json'), testCommand: ['node_modules/.bin/mocha'] }] },
        runCommand: commands({ origin }),
      });
      assert.equal(report.ok, true);
    }
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight treats a JSON null queue as invalid instead of throwing', async () => {
  const f = await fixture();
  try {
    await writeFile(f.queuePath, 'null');
    const report = await runPreflight({
      repoRoot: f.root, queuePath: f.queuePath, env: { HOME: f.root, SONAR_TOKEN: 'present' },
      config: { gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'none'), tirionProviderProfile: 'openai-codex', tirionModel: 'gpt-5.6-luna', tirionFallbackProfile: 'codex-work', tirionFallbackModel: 'gpt-5.6-luna', targets: [] },
      runCommand: commands(),
    });
    assert.equal(report.ok, false);
    assert.match(report.results.map((result) => result.message).join('\\n'), /queue snapshot is invalid/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight blocks invalid and empty queue snapshots', async () => {
  const f = await fixture();
  try {
    for (const queue of ['{}', '[]', '[null]']) {
      await writeFile(f.queuePath, queue);
      const report = await runPreflight({
        repoRoot: f.root, queuePath: f.queuePath, env: { HOME: f.root, SONAR_TOKEN: 'present' },
        config: { gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'none'), tirionProviderProfile: 'openai-codex', tirionModel: 'gpt-5.6-luna', tirionFallbackProfile: 'codex-work', tirionFallbackModel: 'gpt-5.6-luna', targets: [] },
        runCommand: commands(),
      });
      assert.equal(report.ok, false);
      assert.equal(report.results.some((result) => result.blocker && /queue snapshot/.test(result.message)), true);
    }
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('whitespace SONAR_TOKEN shadows a valid token file and blocks preflight', async () => {
  const f = await fixture();
  try {
    const tokenFile = join(f.root, 'token');
    await writeFile(tokenFile, 'valid-token');
    const report = await runPreflight({
      repoRoot: f.root, queuePath: f.queuePath, env: { HOME: f.root, SONAR_TOKEN: '   ' },
      config: { gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile, tirionProviderProfile: 'codex-work', tirionModel: 'gpt-5.6-luna', tirionFallbackProfile: 'openai-codex', tirionFallbackModel: 'gpt-5.6-luna', targets: [] },
      runCommand: commands(),
    });
    assert.equal(report.ok, false);
    assert.match(report.results.map((result) => result.message).join('\\n'), /token is missing or blank/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight reports dirty worktrees as blockers and stale queue warnings without exposing tokens', async () => {
  const f = await fixture();
  try {
    const report = await runPreflight({
      repoRoot: f.root, queuePath: f.queuePath, env: { HOME: f.root, SONAR_TOKEN: 'super-secret' },
      config: { gitBin: 'git', tirionBin: 'tirion', ghBin: 'gh', tokenFile: join(f.root, 'none'), tirionProviderProfile: 'p', tirionModel: 'm', tirionFallbackProfile: 'p', tirionFallbackModel: 'm', targets: [{ name: 'mathjs', repo: 'owner/mathjs', dir: f.target, strykerConfigPath: join(f.root, 'stryker.json'), testCommand: ['node_modules/.bin/mocha'] }] },
      runCommand: commands({ dirty: ' M src/x.js', branch: 'other', sha: 'different' }),
    });
    assert.equal(report.ok, false);
    assert.match(report.results.map((result) => result.message).join('\n'), /dirty|saved queue/);
    assert.doesNotMatch(JSON.stringify(report), /super-secret/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
