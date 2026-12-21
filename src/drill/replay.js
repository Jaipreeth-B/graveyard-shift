import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../config.js';
import { defaultGit, COMMIT_MARKER, findCommittedFix } from '../crew/surgeon.js';
import { validateCommitDiff } from '../crew/fix-validation.js';

export { ensureRepoDeps } from './replay-deps.js';

/**
 * Builds the replay configuration with a sanitized environment object that contains no secret tokens.
 * @param {{ workspace: string, runsDir: string, repoRoot: string, home: string }} options
 */
export function createReplayConfig({ workspace, runsDir, repoRoot, home, pushStaging = false }) {
  const sanitizedEnv = {
    HOME: home,
    RUNS_DIR: runsDir,
    PUSH_STAGING: pushStaging ? '1' : '0',
    OPEN_PR: '0',
    CONFIRM_ON_STAGING: '0',
    ALLOWED_PATHS: 'src/',
    ALLOWED_RULES: 'javascript:S7773',
    TIRION_BIN: '/nonexistent/tirion',
    GH_BIN: '/nonexistent/gh',
    OMEGA_BIN: '/nonexistent/omega',
    TARGETS_JSON: JSON.stringify([
      {
        dir: workspace,
        name: 'proving-ground',
        key: 'proving-ground-replay',
        repo: 'replay-local',
        stagingBranch: 'staging',
        mainBranch: 'main',
        strykerConfigPath: join(repoRoot, 'drill', 'stryker.drill.json'),
        testCommand: ['node_modules/.bin/mocha'],
        allowedPaths: ['src/'],
        allowedRules: ['javascript:S7773'],
      },
    ]),
  };
  return loadConfig(sanitizedEnv);
}

/**
 * Creates an offline mock SonarQube client replaying recorded SonarQube results.
 * @param {{ issues: Array<object> }} recorded
 * @param {{ issueKey: string }} options
 */
export function createRecordedSonarClient(recorded, { issueKey, receiptPath = null, onReceiptWrite } = {}) {
  const calls = { addComment: [], setTags: [], deleteBranch: [] };
  const issues = recorded?.issues ?? [];
  let stagingCount = 0;
  const readReceipt = () => {
    if (!receiptPath || !existsSync(receiptPath)) return { receipts: [], tags: {} };
    try { return JSON.parse(readFileSync(receiptPath, 'utf8')); } catch { return { receipts: [], tags: {} }; }
  };
  const saveReceipt = (value) => {
    if (receiptPath) {
      writeFileSync(receiptPath, `${JSON.stringify(value, null, 2)}\n`);
      onReceiptWrite?.();
    }
  };

  return {
    calls,
    async waitForCeTask() {
      return { status: 'SUCCESS' };
    },
    async searchIssues({ branch }) {
      if (branch === 'staging') {
        stagingCount += 1;
        if (stagingCount > 2) {
          return issues.filter((i) => i.key !== issueKey);
        }
        return [...issues];
      }
      return issues.filter((i) => i.key !== issueKey);
    },
    async qualityGate() {
      return { status: 'OK', failedConditions: [] };
    },
    async getIssue(key) {
      const found = issues.find((i) => i.key === key);
      if (!found) return null;
      const saved = readReceipt();
      return { ...found, tags: saved.tags?.[key] ?? found.tags ?? [] };
    },
    async addComment(key, text) {
      calls.addComment.push({ key, text });
      const saved = readReceipt();
      saved.receipts ??= [];
      if (!saved.receipts.some((r) => r.key === key && r.text === text)) {
        saved.receipts.push({ key, text });
        saveReceipt(saved);
      }
      return { ok: true };
    },
    async setTags(key, tags) {
      calls.setTags.push({ key, tags });
      const saved = readReceipt();
      saved.tags = { ...(saved.tags ?? {}), [key]: [...tags] };
      saveReceipt(saved);
      return { ok: true };
    },
    async deleteBranch({ projectKey, branch }) {
      calls.deleteBranch.push({ projectKey, branch });
      return { ok: true };
    },
  };
}

function resetLeftovers(git, config, branch) {
  try {
    git(['merge', '--abort']);
  } catch {
    // Ignore error if no merge in progress
  }
  git(['reset', '--hard']);
  git(['clean', '-fd']);
  git(['checkout', config.stagingBranch]);
  try {
    git(['branch', '-D', branch]);
  } catch {
    // Ignore error if branch does not exist
  }
}

/**
 * Creates a recorded Surgeon function that applies pre-recorded file replacements without invoking Tirion.
 * @param {object} recordedFix
 * @param {{ git?: Function }} [deps]
 */
export function createRecordedSurgeon(recordedFix, deps = {}) {
  return async function surgeon({ issue, config }) {
    const run = deps.git ?? defaultGit(config);
    const branch = recordedFix.branch;
    const targetPath = join(config.targetDir, recordedFix.file);

    const committed = await findCommittedFix(run, issue, config, branch);
    if (committed) {
      return {
        ...committed,
        explanation: 'Recorded fix replayed (reused)',
      };
    }

    resetLeftovers(run, config, branch);
    const baseCommit = run(['rev-parse', config.stagingBranch]).trim();
    run(['checkout', '-B', branch, config.stagingBranch]);

    let content = readFileSync(targetPath, 'utf8');
    for (const r of recordedFix.replacements) {
      const occurrences = content.split(r.find).length - 1;
      if (occurrences !== 1) {
        throw new Error(`Replacement "${r.find}" occurred ${occurrences} times in ${recordedFix.file}; expected exactly once`);
      }
      content = content.replace(r.find, r.replace);
    }
    writeFileSync(targetPath, content, 'utf8');

    run(['add', '--', recordedFix.file]);
    const commitMsg = `fix(${issue.rule}): ${issue.message} [${issue.file}:${issue.line}] ${COMMIT_MARKER}`;
    run(['commit', '-q', '-m', commitMsg]);
    const commit = run(['rev-parse', 'HEAD']).trim();

    const checked = await validateCommitDiff({ git: run, baseCommit, commit, file: recordedFix.file, maxChangedLines: config.maxChangedLines });
    if (!checked.ok) throw new Error(checked.reason);

    return {
      ok: true,
      branch,
      ...checked,
      linesChanged: checked.linesChanged,
      explanation: 'Recorded fix replayed',
      tirion: null,
      recorded: true,
    };
  };
}

/**
 * Returns the exact sentence string when a shift resume state has surgeon_fix ok and no prover_prove.
 * @param {object} state
 * @returns {string | null}
 */
export function resumeLine(state) {
  const steps = state?.steps ?? {};
  if (steps.surgeon_fix?.ok && !steps.prover_prove) {
    return 'Fix already done, not calling Tirion again, re-running the proof only';
  }
  return null;
}

/**
 * Formats the summary verdict block for judge replay output.
 * @param {object} state
 * @param {object} details
 */
export function summaryText(state, details = {}) {
  const prove = state?.steps?.prover_prove;
  const land = state?.steps?.prover_land;
  const isProven = details.successfulLanding ?? (prove?.proven === true && land?.outcome === 'proven');

  const testsPassing = prove?.evidence?.tests?.passing;
  const mutationKilled = prove?.evidence?.mutation?.killed;
  const mutationTotal = prove?.evidence?.mutation?.total;
  const mutationScore = prove?.evidence?.mutation?.score;
  const scorePct = typeof mutationScore === 'number' ? `${Math.round(mutationScore * 100)}%` : 'not run';
  const gate = prove?.evidence?.sonar?.gate;
  const refusalReason = land?.reason ?? prove?.reason ?? state?.steps?.surgeon_fix?.reason ?? 'proof stages did not run';
  const tirionCalls = details.tirionCalls ?? 0;
  const spendUsd = (details.spendUsd ?? 0).toFixed(2);
  const elapsedSec = (details.elapsedSeconds ?? 0).toFixed(1);

  const lines = [
    '=== GRAVEYARD SHIFT — REPLAY VERDICT ===',
    `Outcome: ${isProven ? 'PROVEN' : 'NOT PROVEN'}`,
    `Tests: ${typeof testsPassing === 'number' ? `${testsPassing} passing` : 'not run'}`,
    `Mutation: ${typeof mutationKilled === 'number' && typeof mutationTotal === 'number' ? `fake bugs killed ${mutationKilled}/${mutationTotal} (score ${scorePct})` : 'not run'}`,
    `SonarQube gate: ${gate ?? 'not run'}${gate ? ' (recorded)' : ''}`,
    `Refusal reason: ${isProven ? 'none' : refusalReason}`,
    `Tirion calls: ${tirionCalls}`,
    `Spend: $${spendUsd}`,
    `Elapsed: ${elapsedSec}s`,
    'Steps: see saved replay state and log',
    'Scans: recorded SonarQube results (offline)',
    'REPLAY (recorded SonarQube results)',
    `VERDICT: ${isProven ? 'PROVEN' : 'NOT PROVEN'}`,
  ];
  return lines.join('\n');
}
