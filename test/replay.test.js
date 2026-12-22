import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';

import { isPathAllowed } from '../src/config.js';
import {
  createRecordedSonarClient,
  createRecordedSurgeon,
  createReplayConfig,
  ensureRepoDeps,
  resumeLine,
  summaryText,
} from '../src/drill/replay.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('replay module', () => {
  it('recorded-sonar.json and recorded-fix.json are valid and aligned', () => {
    const recordedSonarPath = join(REPO_ROOT, 'drill', 'replay', 'recorded-sonar.json');
    const recordedFixPath = join(REPO_ROOT, 'drill', 'replay', 'recorded-fix.json');

    const recordedSonar = JSON.parse(readFileSync(recordedSonarPath, 'utf8'));
    const recordedFix = JSON.parse(readFileSync(recordedFixPath, 'utf8'));

    assert.strictEqual(recordedSonar.issues.length, 10);
    for (const issue of recordedSonar.issues) {
      assert.ok(issue.file.startsWith('src/'));
    }

    const t1Issue = recordedSonar.issues.find((i) => i.key === 'AaKHXot1tjf-GTz1etxs');
    assert.ok(t1Issue);
    assert.strictEqual(t1Issue.rule, 'javascript:S7773');

    assert.strictEqual(recordedFix.issueKey, t1Issue.key);
    assert.strictEqual(recordedFix.sourceCommit, '2ca8598df7e666b748cf5e561b00615ad3f57a43');
    assert.strictEqual(recordedFix.linesChanged, 2);
    assert.equal(recordedFix.replacements.length, 1);
    assert.ok(isPathAllowed(recordedFix.file, { allowedPaths: ['src/'] }));
  });

  it('recorded-fix replacements apply correctly to src/numeric.js', () => {
    const numericPath = join(REPO_ROOT, 'drill', 'proving-ground', 'src', 'numeric.js');
    const original = readFileSync(numericPath, 'utf8');
    const recordedFix = JSON.parse(readFileSync(join(REPO_ROOT, 'drill', 'replay', 'recorded-fix.json'), 'utf8'));

    let content = original;
    for (const r of recordedFix.replacements) {
      const occurrences = content.split(r.find).length - 1;
      assert.strictEqual(occurrences, 1, `find string "${r.find}" must occur exactly once`);
      content = content.replace(r.find, r.replace);
    }

    assert.ok(content.includes('return !Number.isNaN(Number(value));'));
    assert.ok(content.includes('return isNaN(value);'));
  });

  it('createRecordedSonarClient replays SonarQube methods correctly', async () => {
    const recordedSonar = JSON.parse(readFileSync(join(REPO_ROOT, 'drill', 'replay', 'recorded-sonar.json'), 'utf8'));
    const issueKey = 'AaKHXot1tjf-GTz1etxs';
    const sonarClient = createRecordedSonarClient(recordedSonar, { issueKey });

    const task = await sonarClient.waitForCeTask('task-123');
    assert.strictEqual(task.status, 'SUCCESS');

    const stagingIssues = await sonarClient.searchIssues({ branch: 'staging' });
    assert.strictEqual(stagingIssues.length, 10);

    const fixIssues = await sonarClient.searchIssues({ branch: 'night-shift/fix-GTz1etxs' });
    assert.strictEqual(fixIssues.length, 9);
    assert.strictEqual(fixIssues.some((i) => i.key === issueKey), false);

    const gate = await sonarClient.qualityGate({ projectKey: 'p1', branch: 'b1' });
    assert.strictEqual(gate.status, 'OK');

    const issue = await sonarClient.getIssue(issueKey, 'staging');
    assert.strictEqual(issue.key, issueKey);
    assert.ok(Array.isArray(issue.tags));

    await sonarClient.addComment(issueKey, 'test comment');
    await sonarClient.setTags(issueKey, ['tag1']);
    await sonarClient.deleteBranch({ projectKey: 'p1', branch: 'b1' });

    assert.strictEqual(sonarClient.calls.addComment.length, 1);
    assert.strictEqual(sonarClient.calls.setTags.length, 1);
    assert.strictEqual(sonarClient.calls.deleteBranch.length, 1);
  });

  it('notifies the replay drill immediately after a durable receipt write', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'gs-receipt-hook-test-'));
    try {
      const receiptPath = join(tempDir, 'receipt.json');
      let observed = null;
      const sonar = createRecordedSonarClient(
        { issues: [{ key: 'issue-1', tags: [] }] },
        { issueKey: 'issue-1', receiptPath, onReceiptWrite: () => {
          observed = JSON.parse(readFileSync(receiptPath, 'utf8'));
        } },
      );
      await sonar.addComment('issue-1', 'one receipt');
      assert.deepStrictEqual(observed.receipts, [{ key: 'issue-1', text: 'one receipt' }]);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('persistent recorded Sonar receipts survive a worker failure and dedupe recovery', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'gs-receipt-test-'));
    try {
      const recorded = { issues: [{ key: 'issue-1', tags: [] }] };
      const receiptPath = join(tempDir, 'receipt.json');
      const first = createRecordedSonarClient(recorded, { issueKey: 'issue-1', receiptPath });
      await first.addComment('issue-1', 'one receipt');
      await first.setTags('issue-1', ['graveyard-shift-fixed']);
      const recovered = createRecordedSonarClient(recorded, { issueKey: 'issue-1', receiptPath });
      await recovered.addComment('issue-1', 'one receipt');
      assert.deepStrictEqual((await recovered.getIssue('issue-1')).tags, ['graveyard-shift-fixed']);
      assert.strictEqual(JSON.parse(readFileSync(receiptPath, 'utf8')).receipts.length, 1);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('createReplayConfig builds 1 target with sanitized env', () => {
    const home = '/tmp/fake-home';
    const workspace = '/tmp/fake-workspace';
    const runsDir = '/tmp/fake-runs';

    const config = createReplayConfig({ workspace, runsDir, repoRoot: REPO_ROOT, home });

    assert.strictEqual(config.targets.length, 1);
    assert.deepStrictEqual(config.allowedPaths, ['src/']);
    assert.deepStrictEqual(config.allowedRules, ['javascript:S7773']);
    assert.deepStrictEqual(config.targetTestCommand, ['node_modules/.bin/mocha']);
    assert.ok(config.strykerConfigPath.endsWith('drill/stryker.drill.json'));
    assert.strictEqual(config.pushStaging, false);
    assert.strictEqual(config.openPr, false);
    assert.strictEqual(config.confirmOnStaging, false);

    const pushConfig = createReplayConfig({ workspace, runsDir, repoRoot: REPO_ROOT, home, pushStaging: true });
    assert.strictEqual(pushConfig.pushStaging, true);
  });

  it('createRecordedSurgeon applies fix on temp git repo and supports reuse', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'gs-surgeon-test-'));
    try {
      cpSync(join(REPO_ROOT, 'drill', 'proving-ground', 'src'), join(tempDir, 'src'), { recursive: true });
      cpSync(join(REPO_ROOT, 'drill', 'proving-ground', 'test'), join(tempDir, 'test'), { recursive: true });
      cpSync(join(REPO_ROOT, 'drill', 'proving-ground', 'package.json'), join(tempDir, 'package.json'));

      const git = (args) => execFileSync('git', args, { cwd: tempDir, encoding: 'utf8' });

      git(['init', '-q']);
      git(['checkout', '-b', 'staging']);
      git(['config', 'user.name', 'Surgeon Test']);
      git(['config', 'user.email', 'surgeon@test.invalid']);
      git(['add', '-A']);
      git(['commit', '-q', '-m', 'initial']);

      const recordedFix = JSON.parse(readFileSync(join(REPO_ROOT, 'drill', 'replay', 'recorded-fix.json'), 'utf8'));
      const recordedSonar = JSON.parse(readFileSync(join(REPO_ROOT, 'drill', 'replay', 'recorded-sonar.json'), 'utf8'));
      const issue = recordedSonar.issues.find((i) => i.key === recordedFix.issueKey);

      const config = { targetDir: tempDir, stagingBranch: 'staging', maxChangedLines: 20, allowedPaths: ['src/'] };
      const surgeon = createRecordedSurgeon(recordedFix, { git });

      const res1 = await surgeon({ issue, config });
      assert.strictEqual(res1.ok, true);
      assert.strictEqual(res1.branch, recordedFix.branch);
      assert.strictEqual(res1.linesChanged, 2);
      assert.strictEqual(res1.tirion, null);

      const fixedContent = readFileSync(join(tempDir, 'src', 'numeric.js'), 'utf8');
      assert.ok(fixedContent.includes('return !Number.isNaN(Number(value));'));
      assert.ok(fixedContent.includes('return isNaN(value);'));

      const commitCount1 = Number.parseInt(git(['rev-list', '--count', 'HEAD']).trim(), 10);

      const res2 = await surgeon({ issue, config });
      assert.strictEqual(res2.ok, true);
      assert.strictEqual(res2.reused, true);
      assert.strictEqual(res2.commit, res1.commit);

      const commitCount2 = Number.parseInt(git(['rev-list', '--count', 'HEAD']).trim(), 10);
      assert.strictEqual(commitCount1, commitCount2);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('resumeLine and summaryText format expected outputs', () => {
    const resumedState = {
      steps: {
        surgeon_fix: { ok: true, commit: 'abcdef' },
      },
    };
    assert.strictEqual(
      resumeLine(resumedState),
      'Fix already done, not calling Tirion again, re-running the proof only',
    );

    const emptyState = {};
    assert.strictEqual(resumeLine(emptyState), null);

    const provenState = {
      steps: {
        prover_prove: {
          proven: true,
          evidence: {
            tests: { passing: 10 },
            mutation: { killed: 2, total: 2, score: 1.0 },
            sonar: { gate: 'OK' },
          },
        },
        prover_land: { outcome: 'proven' },
      },
    };

    const text = summaryText(provenState, { tirionCalls: 0, spendUsd: 0, elapsedSeconds: 15.2 });
    assert.ok(text.includes('REPLAY (recorded SonarQube results)'));
    assert.ok(text.includes('Steps: see saved replay state and log'));

    const refused = summaryText({ steps: { prover_prove: { skipped: true, reason: 'no fix to prove' }, prover_land: { skipped: true, outcome: 'nothing to land', reason: 'no fix to prove' } } });
    assert.ok(refused.includes('Tests: not run'));
    assert.ok(refused.includes('Mutation: not run'));
    assert.ok(refused.includes('SonarQube gate: not run'));
    assert.ok(refused.includes('Refusal reason: no fix to prove'));
    assert.ok(refused.includes('VERDICT: NOT PROVEN'));

    const unlanded = summaryText({ steps: { prover_prove: { proven: true } } });
    assert.ok(unlanded.includes('Outcome: NOT PROVEN'));
    assert.ok(unlanded.includes('Refusal reason: proof stages did not run'));
    assert.ok(text.includes('Tirion calls: 0'));
    assert.ok(text.includes('VERDICT: PROVEN'));
  });

  it('ensureRepoDeps installs repo dependencies when node_modules/@future-agi/omega-core is missing', () => {
    const repoRoot = '/test/repo/root';
    const expectedCheckPath = join(repoRoot, 'node_modules', '@future-agi', 'omega-core');
    const checkedPaths = [];
    const runNpmCalls = [];
    const loggedMessages = [];

    const result = ensureRepoDeps({
      repoRoot,
      exists: (p) => {
        checkedPaths.push(p);
        return false;
      },
      runNpm: (args, cwd) => {
        runNpmCalls.push({ args, cwd });
      },
      log: (msg) => {
        loggedMessages.push(msg);
      },
    });

    assert.deepStrictEqual(checkedPaths, [expectedCheckPath]);
    assert.strictEqual(runNpmCalls.length, 1);
    assert.deepStrictEqual(runNpmCalls[0], {
      args: ['install', '--prefer-offline', '--no-audit', '--no-fund'],
      cwd: repoRoot,
    });
    assert.deepStrictEqual(loggedMessages, ['Installing repo dependencies (npm install)...']);
    assert.deepStrictEqual(result, { installed: true });
  });

  it('ensureRepoDeps skips install when node_modules/@future-agi/omega-core exists', () => {
    const repoRoot = '/test/repo/root';
    const expectedCheckPath = join(repoRoot, 'node_modules', '@future-agi', 'omega-core');
    const checkedPaths = [];
    const runNpmCalls = [];
    const loggedMessages = [];

    const result = ensureRepoDeps({
      repoRoot,
      exists: (p) => {
        checkedPaths.push(p);
        return true;
      },
      runNpm: (args, cwd) => {
        runNpmCalls.push({ args, cwd });
      },
      log: (msg) => {
        loggedMessages.push(msg);
      },
    });

    assert.deepStrictEqual(checkedPaths, [expectedCheckPath]);
    assert.strictEqual(runNpmCalls.length, 0);
    assert.strictEqual(loggedMessages.length, 0);
    assert.deepStrictEqual(result, { installed: false });
  });

  it('bin/replay.js imports no src modules statically before preflight', () => {
    const binReplayPath = new URL('../bin/replay.js', import.meta.url);
    const binReplaySrc = readFileSync(binReplayPath, 'utf8');

    assert.strictEqual(
      /^\s*import\s[^;]*from\s+['"]\.\.\/src\/(?!drill\/replay-deps\.js)/m.test(binReplaySrc),
      false,
      'bin/replay.js must not statically import any ../src/ module except ../src/drill/replay-deps.js',
    );

    assert.ok(
      /^ensureRepoDeps\(/m.test(binReplaySrc),
      'bin/replay.js must call ensureRepoDeps at top level',
    );

    assert.ok(binReplaySrc.includes('--after-push'));
    assert.ok(binReplaySrc.includes('temporary local bare remote'));
    assert.ok(binReplaySrc.includes('immediately after push'));
    assert.match(
      binReplaySrc,
      /argv\.includes\('--after-push'\) \? 'after-push' : 'during-mutation';/,
      'the default replay must plant the mid-proof kill the README promises',
    );

    assert.ok(
      binReplaySrc.includes("import { ensureRepoDeps } from '../src/drill/replay-deps.js';") ||
        binReplaySrc.includes('import { ensureRepoDeps } from "../src/drill/replay-deps.js";'),
      'bin/replay.js must import ensureRepoDeps from ../src/drill/replay-deps.js',
    );

    const replayDepsPath = new URL('../src/drill/replay-deps.js', import.meta.url);
    const replayDepsSrc = readFileSync(replayDepsPath, 'utf8');

    assert.ok(
      /^\s*import\s+.*from\s+['"]node:path['"];?\s*$/m.test(replayDepsSrc),
      'src/drill/replay-deps.js must import from node:path',
    );
    assert.strictEqual(
      /^\s*import\s+.*from\s+['"](?!node:path['"])/m.test(replayDepsSrc),
      false,
      'src/drill/replay-deps.js must only import node:path',
    );
  });
});
