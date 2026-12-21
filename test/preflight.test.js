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

function commands({ dirty = '', branch = 'night-shift/staging', sha = 'abc' } = {}) {
  return async (file, args) => {
    if (args[0] === 'command') return { stdout: '/usr/bin/' + args[1] };
    if (args[0] === 'status') return { stdout: dirty };
    if (args[0] === 'branch') return { stdout: branch };
    if (args[0] === 'rev-parse') return { stdout: sha };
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

test('preflight reports wrong model and configured branch even without a queue snapshot', async () => {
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
    assert.match(messages, /default openai-codex, not the local codex-work/);
    assert.match(messages, /configured staging branch/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('preflight reports dirty and stale saved queue as blockers without exposing tokens', async () => {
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
