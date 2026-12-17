import { execFileSync } from 'node:child_process';
import { CommandSubagentRunner, createShellSubagentProfile, LocalSandbox } from '@future-agi/omega-core';

/**
 * The instruction Tirion receives on stdin for one SonarQube issue.
 * @param {{rule: string, file: string, line: number, message: string, key?: string}} issue
 */
export function buildTirionPrompt(issue) {
  return [
    'Fix exactly this one SonarQube issue and nothing else.',
    '',
    `Rule: ${issue.rule}`,
    `File: ${issue.file}`,
    `Line: ${issue.line}`,
    `Message: ${issue.message}`,
    '',
    'Rules:',
    `- Change only the file ${issue.file}, and only the lines needed to resolve this issue.`,
    '- Keep behaviour identical: no refactoring, renaming, reformatting or unrelated fixes.',
    '- Do not edit tests, configuration, package manifests, lockfiles or dependencies.',
    '- Do not install anything.',
    '- Do not commit, and do not run git commands that change history or branches (commit, reset, rebase, checkout, stash, push).',
    '- Leave the change uncommitted in the working tree; it will be reviewed and committed for you.',
  ].join('\n');
}

/**
 * The Omega shell profile that runs Tirion headless under setpriv, so Linux kills Tirion if the crew dies.
 * @param {ReturnType<import('../config.js').loadConfig>} config
 * @param {string} repoDir
 */
export function tirionProfile(config, repoDir) {
  return createShellSubagentProfile({
    id: 'tirion-surgeon',
    name: 'Tirion (Surgeon)',
    command: 'setpriv',
    args: [
      '--pdeathsig', 'KILL', '--',
      config.tirionBin,
      '--cd', repoDir,
      '--in-process',
      '--build-base-model', config.tirionModel,
      '--access', 'workspace',
      '--max-model-requests', String(config.tirionMaxRequests),
      '--format', 'result-json',
      '--quiet',
      '--prompt', '-',
    ],
    env: { TIRION_BUILD_PROVIDER_PROFILE: config.tirionProviderProfile },
    timeoutMs: config.tirionTimeoutMs,
  });
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Paths from `git status --porcelain` (handles renames and quoted paths). */
function touchedPaths(porcelain) {
  return porcelain
    .split('\n')
    .filter((l) => l.trim())
    .flatMap((l) => l.slice(3).split(' -> '))
    .map((p) => (p.startsWith('"') ? JSON.parse(p) : p));
}

/** Min start .. max end of the new side of `git diff -U0` hunks. */
export function changedRange(diff) {
  let start = Infinity;
  let end = -Infinity;
  for (const m of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const s = Number(m[1]);
    const n = m[2] === undefined ? 1 : Number(m[2]);
    start = Math.min(start, s);
    end = Math.max(end, n === 0 ? s : s + n - 1);
  }
  return Number.isFinite(start) ? [start, end] : null;
}

function checkChange(git, issue, maxChangedLines) {
  const touched = touchedPaths(git(['status', '--porcelain', '--untracked-files=all']));
  if (touched.length === 0) return { reason: 'Tirion changed nothing' };
  const others = touched.filter((p) => p !== issue.file);
  if (others.length) return { reason: `Tirion touched other files: ${others.join(', ')}` };
  const rows = git(['diff', '--numstat', '--', issue.file]).trim().split('\n').filter(Boolean);
  if (rows.length !== 1) return { reason: `unexpected diff for ${issue.file}` };
  const [added, deleted] = rows[0].split('\t');
  const linesChanged = Number(added) + Number(deleted);
  if (!Number.isInteger(linesChanged) || linesChanged < 1 || linesChanged > maxChangedLines) {
    return { reason: `changed ${added}+/${deleted}- lines; allowed 1..${maxChangedLines}` };
  }
  const range = changedRange(git(['diff', '-U0', '--', issue.file]));
  if (!range) return { reason: `no hunks found for ${issue.file}` };
  return { linesChanged, range };
}

/**
 * Runs git by its absolute path (config.gitBin), never by PATH lookup, in the target repo.
 */
export function defaultGit(config) {
  return (args) => execFileSync(config.gitBin, args, { cwd: config.targetDir, encoding: 'utf8' });
}

/**
 * Lets Tirion fix one issue on a fresh fix branch off staging, checks the change and commits it.
 */
export async function surgeon({ issue, config, git, runner, trace, sandbox }) {
  const run = git ?? defaultGit(config);
  const agentRunner = runner ?? new CommandSubagentRunner();
  const box = sandbox ?? new LocalSandbox({ mode: 'local', root: config.targetDir, inheritEnv: false });

  if (run(['status', '--porcelain']).trim()) {
    return { ok: false, reason: 'working tree is not clean' };
  }
  const branch = `night-shift/fix-${issue.key.slice(-8)}`;
  run(['checkout', '-B', branch, config.stagingBranch]);

  const abandon = (reason) => {
    run(['checkout', '--', '.']);
    run(['clean', '-fd']);
    run(['checkout', config.stagingBranch]);
    run(['branch', '-D', branch]);
    return { ok: false, reason, branch };
  };

  let result;
  try {
    result = await agentRunner.run({
      task: buildTirionPrompt(issue),
      profile: tirionProfile(config, config.targetDir),
      sandbox: box,
      trace,
      parent: { agentId: 'surgeon' },
    });
  } catch (err) {
    return abandon(`Tirion failed to run: ${err?.message ?? err}`);
  }
  const out = parseJson(result?.stdout ?? '');
  const micros = out?.usage?.turn?.estimated_usd_micros;
  const tirion = {
    status: out?.outcome?.status ?? result?.status ?? 'unknown',
    usd: typeof micros === 'number' ? micros / 1e6 : null,
    seconds: typeof result?.durationMs === 'number' ? result.durationMs / 1000 : null,
  };
  if (result?.timedOut || result?.cancelled || (result?.exitCode ?? 0) !== 0) {
    return { ...abandon(`Tirion did not finish (exit ${result?.exitCode}, status ${tirion.status})`), tirion };
  }

  const check = checkChange(run, issue, config.maxChangedLines);
  if (check.reason) return { ...abandon(check.reason), tirion };

  run(['add', '--', issue.file]);
  run([
    'commit', '-q', '-m',
    `fix(${issue.rule}): ${issue.message} [${issue.file}:${issue.line}] (Graveyard Shift, written by Tirion)`,
  ]);
  const commit = run(['rev-parse', 'HEAD']).trim();
  return {
    ok: true,
    branch,
    commit,
    file: issue.file,
    changedRange: check.range,
    linesChanged: check.linesChanged,
    tirion,
  };
}
