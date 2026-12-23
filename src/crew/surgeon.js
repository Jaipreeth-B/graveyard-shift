import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CommandSubagentRunner, createShellSubagentProfile, LocalSandbox } from '@future-agi/omega-core';
import { isPathAllowed } from '../config.js';
import { openCrewMemory } from './memory.js';
import { changedRanges, changedRangeFromRanges, validateCommitDiff } from './fix-validation.js';
import { deadlineTimeoutMs } from '../shift/proof-timing.js';

/**
 * Returns true only when provider-limit wording or a structured HTTP 429 is present.
 * Bare numbers are deliberately not evidence: model output commonly contains token counts,
 * session ids, and test totals that happen to contain 429.
 * @param {unknown} text
 * @returns {boolean}
 */
export function isProviderLimit(text) {
  if (!text) return false;
  if (typeof text === 'object') {
    const status = text.status ?? text.status_code ?? text.http_status ?? text.httpStatus;
    const code = text.code;
    if (status === 429 || code === 429) return true;
    for (const key of ['error', 'message', 'reason', 'detail', 'type', 'stop_reason', 'stopReason']) {
      if (text[key] && isProviderLimit(text[key])) return true;
    }
    return false;
  }
  const s = String(text);
  const trimmed = s.trim();
  // Tirion diagnostics often quote an error as an example (for example, "quota exceeded").
  // Parse complete structured responses first; only unquoted prose is evidence otherwise.
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      return isProviderLimit(parsed);
    } catch {
      // Fall through to the conservative prose check for non-JSON diagnostics.
    }
  }
  const prose = stripQuotedStrings(s);
  return /usage[\s_-]+limit|rate[\s_-]+limit(?:ed)?|too many requests|insufficient[_\s-]+quota|(?:quota[\s_-]+(?:exceeded|exhausted|reached)|exceeded(?:\s+your)?(?:\s+current)?\s+quota)|overloaded|429\s+too many requests|(?:http(?:\s+status)?|status(?:\s+code)?|status_code|http_status|code|error)\s*["']?\s*:?\s*["']?429\b/i.test(prose);
}

/**
 * Remove complete quoted spans without backtracking over long diagnostics.
 * An unmatched opening quote is kept so malformed evidence is handled conservatively.
 * @param {string} text
 * @returns {string}
 */
function stripQuotedStrings(text) {
  const output = [];
  let segmentStart = 0;
  let quoteStart = -1;
  let quote = '';
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoteStart < 0) {
      // A natural-language apostrophe (You've, It'll, etc.) is not a quote.
      if (char === "'" && /[A-Za-z0-9_$]/.test(text[i - 1] ?? '') && /[A-Za-z0-9_$]/.test(text[i + 1] ?? '')) continue;
      if (char === '"' || char === "'" || char === '`') {
        quoteStart = i;
        quote = char;
        escaped = false;
      }
      continue;
    }
    if (escaped) {
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === quote) {
      output.push(text.slice(segmentStart, quoteStart), ' ');
      segmentStart = i + 1;
      quoteStart = -1;
      quote = '';
    }
  }

  output.push(text.slice(segmentStart));
  return output.join('');
}

function redactSensitive(text) {
  return String(text ?? '')
    .replace(/(bearer\s+)[^\s,}]+/gi, '$1[REDACTED]')
    .replace(/((?:api[_-]?key|token|secret|password)["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi, '$1[REDACTED]');
}

function shellQuoteArg(arg) {
  const value = String(arg);
  return /^[A-Za-z0-9_.\/:=,@%+\-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

function formatTestCommand(testCommand) {
  return Array.isArray(testCommand) && testCommand.length > 0
    ? testCommand.map(shellQuoteArg).join(' ')
    : null;
}

function evidenceText(value) {
  if (value && typeof value === 'object') {
    for (const key of ['error', 'reason', 'message', 'detail']) {
      if (value[key]) return evidenceText(value[key]);
    }
    if (value.outcome?.reason) return evidenceText(value.outcome.reason);
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value ?? '');
}

function boundedEvidence(text, maxChars = 400) {
  const clean = redactSensitive(evidenceText(text)).trim();
  return clean ? clean.slice(0, maxChars) : null;
}

/**
 * Builds note lines for Surgeon from recalled memories.
 */
export function buildMemoryNotes(recalledMemories, file) {
  if (!Array.isArray(recalledMemories) || recalledMemories.length === 0) return [];
  const notes = [];
  for (const m of recalledMemories) {
    const kind = m.metadata?.kind ?? m.tags?.[2];
    if (kind === 'tirion-struggled') {
      const reason = m.metadata?.reason ?? 'step_limit';
      notes.push(`Last night Tirion hit ${reason} in this file: change only the flagged expression, do not explore the rest of the file.`);
    } else if (kind === 'proven') {
      const rule = m.metadata?.rule ?? 'the rule';
      const lines = m.metadata?.linesChanged ?? 0;
      notes.push(`Proven fix on this file for ${rule}: changed ${lines} lines.`);
    }
  }
  return notes.slice(0, 5);
}

/**
 * The instruction Tirion receives on stdin for one SonarQube issue.
 * @param {{rule: string, file: string, line: number, message: string, key?: string}} issue
 * @param {string[]|string} [notes] Optional notes from past nights (max 5 lines)
 * @param {string} [repairInstruction] Optional focused recovery instruction
 * @param {string[]} [testCommand] Target-specific test command as argv
 */
export function buildTirionPrompt(issue, notes = [], repairInstruction = '', testCommand = []) {
  const noteLines = Array.isArray(notes)
    ? notes.slice(0, 5)
    : typeof notes === 'string' && notes
    ? [notes]
    : [];

  const parts = [
    'Fix exactly this one SonarQube issue and nothing else.',
    '',
    `Rule: ${issue.rule}`,
    `File: ${issue.file}`,
    `Line: ${issue.line}`,
    `Message: ${issue.message}`,
  ];

  if (noteLines.length > 0) {
    parts.push('');
    parts.push('Notes from past nights:');
    for (const note of noteLines) {
      parts.push(`- ${note}`);
    }
  }
  if (issue.rule === PILOT_S7727_RULE && issue.file === PILOT_S7727_FILE) {
    parts.push('');
    parts.push('Focused pilot instruction:');
    parts.push(`- ${pilotInstruction}`);
  }
  if (repairInstruction) {
    parts.push('');
    parts.push('Focused recovery instruction:');
    parts.push(`- ${repairInstruction}`);
  }

  parts.push('');
  parts.push('Rules:');
  if (issue.rule === 'javascript:S7773' && /\b(isNaN|isFinite)\b/.test(issue.message ?? '')) {
    parts.push('- Global isNaN(x) and isFinite(x) convert x to a number first; Number.isNaN and Number.isFinite do not. To keep behaviour identical write Number.isNaN(Number(x)) or Number.isFinite(Number(x)), unless the code just above makes it certain that x is already a number.');
  }
  parts.push(`- Change only the file ${issue.file}, and only the lines needed to resolve this issue.`);
  if (issue.rule === 'javascript:S7773') {
    parts.push(`- Make only the change that the message above asks for, and only on line ${issue.line}. Other kinds of problem on this line, and the same problem on other lines, have their own ticket: leave them exactly as they are.`);
  }
  parts.push('- Keep behaviour identical: no refactoring, renaming, reformatting or unrelated fixes.');
  parts.push('- Do not edit tests, configuration, package manifests, lockfiles or dependencies.');
  parts.push('- Do not install anything.');
  const formattedTestCommand = formatTestCommand(testCommand);
  if (formattedTestCommand) {
    parts.push(`- If you run tests, run exactly this command from the repository root: ${formattedTestCommand}`);
    parts.push('- Do not use `npm test` or other test scripts: they can fail here for reasons unrelated to your change.');
  }
  parts.push('- Do not commit, and do not run git commands that change history or branches (commit, reset, rebase, checkout, stash, push).');
  parts.push('- Leave the change uncommitted in the working tree; it will be reviewed and committed for you.');

  return parts.join('\n');
}

/**
 * The Omega shell profile that runs Tirion headless under setpriv, so Linux kills Tirion if the crew dies.
 * @param {ReturnType<import('../config.js').loadConfig>} config
 * @param {string} repoDir
 * @param {{profile?: string, model?: string}} [options]
 */
export function tirionProfile(config, repoDir, options = {}) {
  const providerProfile = options.profile ?? config.tirionProviderProfile;
  const baseModel = options.model ?? config.tirionModel;
  return createShellSubagentProfile({
    id: 'tirion-surgeon',
    name: 'Tirion (Surgeon)',
    command: 'setpriv',
    args: [
      '--pdeathsig', 'KILL', '--',
      config.tirionBin,
      '--cd', repoDir,
      '--in-process',
      '--build-base-model', baseModel,
      '--access', 'workspace',
      '--max-model-requests', String(config.tirionMaxRequests),
      '--format', 'result-json',
      '--quiet',
      '--prompt', '-',
    ],
    env: { TIRION_BUILD_PROVIDER_PROFILE: providerProfile },
    timeoutMs: deadlineTimeoutMs({ ...config, commandTimeoutMs: config.tirionTimeoutMs }, config.now) ?? config.tirionTimeoutMs,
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
  return changedRangeFromRanges(changedRanges(diff));
}

export { changedRanges };

const PILOT_S7727_RULE = 'javascript:S7727';
const PILOT_S7727_FILE = 'lib/utils/under-dash.js';
const PILOT_S7727_EXPRESSION = /^(?<indent>[ \t]*)(?<return>return[ \t]+)?(?<receiver>[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.(?<method>some|every|map|forEach)\((?<callback>[A-Za-z_$][\w$]*)\);[ \t]*$/;

/**
 * Fail-closed pilot validation for the one approved ExcelJS S7727 transformation.
 * It accepts exactly one simple statement replacement and no other byte changes.
 */
export function validatePilotS7727({ issue, oldText, newText }) {
  if (issue?.rule !== PILOT_S7727_RULE) return { ok: true };
  if (issue?.file !== PILOT_S7727_FILE) return { ok: false, reason: `S7727 pilot supports only ${PILOT_S7727_FILE}` };
  if (typeof oldText !== 'string' || typeof newText !== 'string' || oldText === newText) {
    return { ok: false, reason: 'S7727 pilot requires one supported expression transformation' };
  }
  const oldLines = oldText.split(/(?<=\n)/);
  const newLines = newText.split(/(?<=\n)/);
  if (oldLines.length !== newLines.length) return { ok: false, reason: 'S7727 pilot rejects added or removed lines' };
  let changed = 0;
  let replacement = null;
  for (let i = 0; i < oldLines.length; i++) {
    if (oldLines[i] === newLines[i]) continue;
    changed += 1;
    const oldLine = oldLines[i].replace(/\r?\n$/, '');
    const oldMatch = oldLine.match(PILOT_S7727_EXPRESSION);
    if (!oldMatch || oldMatch.groups.receiver !== 'obj' || oldMatch.groups.callback !== 'cb') {
      return { ok: false, reason: 'S7727 pilot supports only obj.method(cb); or return obj.method(cb);' };
    }
    if (issue?.line != null && i + 1 !== Number(issue.line)) {
      return { ok: false, reason: `S7727 pilot changed line ${i + 1}, expected ${issue.line}` };
    }
    const lineEnding = oldLines[i].endsWith('\r\n') ? '\r\n' : oldLines[i].endsWith('\n') ? '\n' : '';
    const expected = `${oldMatch.groups.indent}${oldMatch.groups.return ?? ''}${oldMatch.groups.receiver}.${oldMatch.groups.method}((value, index, array) => ${oldMatch.groups.callback}(value, index, array));${lineEnding}`;
    replacement = { oldLine: oldLines[i], newLine: newLines[i], expected };
  }
  if (changed !== 1 || !replacement || replacement.newLine !== replacement.expected) {
    return { ok: false, reason: 'S7727 pilot rejects extra edits or a non-exact callback expansion' };
  }
  return { ok: true };
}

const pilotInstruction = 'For javascript:S7727 in ExcelJS lib/utils/under-dash.js only: make exactly one native array some/every/map/forEach expansion from obj.method(cb); (or return obj.method(cb);) to obj.method((value, index, array) => cb(value, index, array)); preserve the receiver, method, callback and argument order exactly; do not make any other edit.';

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

/** The marker every Surgeon commit message carries. */
export const COMMIT_MARKER = '(Graveyard Shift, written by Tirion)';

/** True when the git command succeeds (exit 0), false when it throws. */
function succeeds(git, args) {
  try {
    git(args);
    return true;
  } catch {
    return false;
  }
}

/** The commit a ref points at, or null when the ref does not exist (quiet: no stderr noise). */
function resolveRef(git, ref) {
  try {
    return git(['rev-parse', '-q', '--verify', `${ref}^{commit}`]).trim() || null;
  } catch {
    return null;
  }
}

/**
 * A fix a killed run already committed: the fix branch exists, sits exactly one Surgeon commit ahead of staging
 * (and staging has not moved past its base), and that commit changes only issue.file within the line limit.
 * Returns the Surgeon result to reuse, or null.
 */
export async function findCommittedFix(git, issue, config, branch) {
  const staging = config.stagingBranch;
  const commit = resolveRef(git, `refs/heads/${branch}`);
  if (!commit) return null;
  try {
    if (git(['rev-list', '--count', `${commit}..${staging}`]).trim() !== '0') return null;
    if (!git(['log', '-1', '--format=%B', commit]).includes(COMMIT_MARKER)) return null;
    const baseCommit = git(['rev-parse', `${commit}^`]).trim();
    if (baseCommit !== resolveRef(git, staging)) return null;
    const pilotCheck = issue?.rule === PILOT_S7727_RULE
      ? validatePilotS7727({
        issue,
        oldText: String(git(['show', `${baseCommit}:${issue.file}`])),
        newText: String(git(['show', `${commit}:${issue.file}`])),
      })
      : { ok: true };
    if (!pilotCheck.ok) return null;
    const checked = await validateCommitDiff({ git, baseCommit, commit, file: issue.file, maxChangedLines: config.maxChangedLines });
    if (!checked.ok) return null;
    return { ok: true, reused: true, branch, ...checked, tirion: null };
  } catch {
    return null;
  }
}

/** Clears what a killed run may have left: a half-done merge, edits, untracked files and the stale fix branch. */
function resetLeftovers(git, config, branch) {
  if (resolveRef(git, 'MERGE_HEAD')) git(['merge', '--abort']);
  git(['reset', '--hard']);
  git(['clean', '-fd']);
  git(['checkout', config.stagingBranch]);
  if (resolveRef(git, `refs/heads/${branch}`)) git(['branch', '-D', branch]);
}

/**
 * Runs git by its absolute path (config.gitBin), never by PATH lookup, in the target repo.
 */
export function defaultGit(config) {
  return (args, cwd) => execFileSync(config.gitBin, args, { cwd: cwd ?? config.targetDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
}

function ensureGitIdentity(run) {
  try {
    run(['var', 'GIT_AUTHOR_IDENT']);
  } catch {
    run(['config', 'user.name', 'Graveyard Shift']);
    run(['config', 'user.email', 'night-shift@graveyard-shift.invalid']);
  }
}

/**
 * Lets Tirion fix one issue on a fresh fix branch off staging, checks the change and commits it.
 * Resume-safe: a fix a killed run already committed is returned (reused: true) without calling Tirion, and any
 * other leftovers of a killed run (merge in progress, dirty tree, stale fix branch) are reset first.
 */
export async function surgeon({ issue, config, git, runner, trace, sandbox, provider, model, crewMemory, memoryNotes }) {
  const run = git ?? defaultGit(config);
  const agentRunner = runner ?? new CommandSubagentRunner();
  const box = sandbox ?? new LocalSandbox({ mode: 'local', root: config.targetDir, inheritEnv: false });

  const branch = `night-shift/fix-${issue.key.slice(-8)}`;
  if (issue.rule === PILOT_S7727_RULE && issue.file !== PILOT_S7727_FILE) {
    return { ok: false, reason: `S7727 pilot supports only ${PILOT_S7727_FILE}`, branch };
  }
  if (!isPathAllowed(issue.file, config)) {
    return { ok: false, reason: `file ${issue.file} is not allowed`, branch };
  }

  const committed = await findCommittedFix(run, issue, config, branch);
  if (committed) return committed;
  resetLeftovers(run, config, branch);
  const baseCommit = run(['rev-parse', config.stagingBranch]).trim();
  run(['checkout', '-B', branch, config.stagingBranch]);

  const abandon = (reason) => {
    run(['checkout', '--', '.']);
    run(['clean', '-fd']);
    run(['checkout', config.stagingBranch]);
    run(['branch', '-D', branch]);
    return { ok: false, reason, branch };
  };

  let currentProvider = provider ?? (config.useFallback ? 'fallback' : 'main');
  let currentProfile = currentProvider === 'fallback' ? config.tirionFallbackProfile : (config.tirionProviderProfile);
  let currentModel = currentProvider === 'fallback' ? config.tirionFallbackModel : (config.tirionModel);
  if (model) currentModel = model;

  let notes = memoryNotes ?? [];
  if ((!notes || notes.length === 0) && (crewMemory || config)) {
    let memStore = crewMemory;
    if (!memStore && config) {
      try {
        memStore = await openCrewMemory({ config });
      } catch {
        memStore = null;
      }
    }
    if (memStore) {
      try {
        const recalled = await memStore.recallForFile(issue.file);
        notes = buildMemoryNotes(recalled, issue.file);
      } catch {
        notes = [];
      }
    }
  }

  let result;
  let out;
  let tirionRunError = null;
  const tirionAttempts = [];
  const pilotOriginal = issue.rule === PILOT_S7727_RULE && issue.file === PILOT_S7727_FILE
    ? readFileSync(join(config.targetDir, issue.file), 'utf8')
    : null;

  const executeRun = async (prof, mod, repairInstruction = '') => {
    if (config.deadline !== undefined && deadlineTimeoutMs({ ...config, commandTimeoutMs: config.tirionTimeoutMs }, config.now) === null) {
      const err = new Error('deadline passed before Tirion call could start');
      err.deadline = true;
      return { res: null, parsed: null, err };
    }
    try {
      const res = await agentRunner.run({
        task: buildTirionPrompt(issue, notes, repairInstruction, config.targetTestCommand),
        profile: tirionProfile(config, config.targetDir, { profile: prof, model: mod }),
        sandbox: box,
        trace,
        parent: { agentId: 'surgeon' },
      });
      const parsed = parseJson(res?.stdout ?? '');
      tirionAttempts.push({
        status: parsed?.outcome?.status ?? res?.status ?? 'unknown',
        usd: typeof parsed?.usage?.turn?.estimated_usd_micros === 'number' ? parsed.usage.turn.estimated_usd_micros / 1e6 : null,
        provider: prof === config.tirionFallbackProfile && mod === config.tirionFallbackModel ? (prof === config.tirionProviderProfile && mod === config.tirionModel ? currentProvider : 'fallback') : currentProvider,
        model: mod,
      });
      return { res, parsed, err: null };
    } catch (err) {
      tirionAttempts.push({ status: 'error', usd: null, provider: currentProvider, model: mod, error: err?.message ?? String(err) });
      return { res: null, parsed: null, err };
    }
  };

  ({ res: result, parsed: out, err: tirionRunError } = await executeRun(
    currentProfile,
    currentModel,
    config.shiftAttempt === 2
      ? `Repair only ${issue.rule} at ${issue.file}:${issue.line}. This is the focused second shift attempt: inspect that exact expression, make the smallest valid change, and stop; do not repeat broad exploration or touch any other file.`
      : '',
  ));

  const providerLimitTexts = () => [
    tirionRunError?.message ?? '',
    result?.stderr ?? '',
    out,
    out?.error ?? '',
    out?.outcome?.reason ?? '',
    out?.outcome?.status ?? '',
    out?.stop_reason ?? '',
    out?.stopReason ?? '',
    out?.status ?? '',
  ];
  const limitEvidence = () => providerLimitTexts().find((text) => isProviderLimit(text));
  const hasLimit = () => Boolean(limitEvidence());

  let isLimit = hasLimit();
  let providerEvidence = limitEvidence();
  const initialProviderStderr = result?.stderr ?? '';
  const outcomeStatus = () => out?.outcome?.status;
  const outcomeReason = () => out?.outcome?.reason ?? out?.error ?? '';
  const recoveryExhausted = () =>
    ['incomplete', 'failed'].includes(outcomeStatus()) && /recovery_exhausted/i.test(outcomeReason());

  // The shift supervisor owns retries. Standalone Surgeon calls retain their one focused retry.
  if (!config.shiftAttempt && recoveryExhausted()) {
    resetLeftovers(run, config, branch);
    run(['checkout', '-B', branch, config.stagingBranch]);
    ({ res: result, parsed: out, err: tirionRunError } = await executeRun(
      currentProfile,
      currentModel,
      `Repair only ${issue.rule} at ${issue.file}:${issue.line}. Inspect that exact expression, make the smallest valid change, and stop; do not repeat broad exploration or touch any other file.`,
    ));
    isLimit = hasLimit();
    providerEvidence = limitEvidence();
  }

  const runFailed = () => Boolean(tirionRunError || result?.timedOut || result?.cancelled || (result?.exitCode ?? 0) !== 0 || out?.outcome?.status === 'error' || out?.outcome?.status === 'incomplete' || out?.outcome?.status === 'failed' || result?.status === 'failed' || result?.status === 'error');
  const isFailed = runFailed();
  if (isFailed && isLimit && currentProvider === 'main') {
    const sameFallback = config.tirionFallbackProfile === config.tirionProviderProfile && config.tirionFallbackModel === config.tirionModel;
    if (!sameFallback) {
      currentProvider = 'fallback';
      currentProfile = config.tirionFallbackProfile;
      currentModel = config.tirionFallbackModel;
      // The first model may have stopped halfway through an edit; the fallback starts from clean code.
      resetLeftovers(run, config, branch);
      run(['checkout', '-B', branch, config.stagingBranch]);
      ({ res: result, parsed: out, err: tirionRunError } = await executeRun(currentProfile, currentModel));
      isLimit = hasLimit();
      providerEvidence = limitEvidence();
    } else {
      out = { outcome: { status: 'failed', reason: 'fallback quota paused: fallback profile and model are identical to the main provider' } };
      tirionRunError = null;
      result = { status: 'failed' };
      isLimit = true;
    }
  }

  const micros = out?.usage?.turn?.estimated_usd_micros;
  const tirion = {
    status: out?.outcome?.status ?? result?.status ?? 'unknown',
    usd: typeof micros === 'number' ? micros / 1e6 : null,
    seconds: typeof result?.durationMs === 'number' ? result.durationMs / 1000 : null,
    provider: currentProfile,
    providerRole: currentProvider,
    model: currentModel,
    calls: tirionAttempts.length,
    totalUsd: tirionAttempts.reduce((sum, attempt) => sum + (attempt.usd ?? 0), 0),
    attempts: tirionAttempts,
  };

  const check = checkChange(run, issue, config.maxChangedLines);

  const isInfraStatus = out?.outcome?.status === 'error' || out?.outcome?.status === 'incomplete' || out?.outcome?.status === 'failed' || result?.status === 'failed' || result?.status === 'error';
  const infraErrPattern = /provider|workspace record|auth|network|crash/i;
  const errText = [out?.error, out?.outcome?.reason, result?.stderr].filter(Boolean).join(' ');

  const isInfraError = Boolean(
    tirionRunError ||
    result?.timedOut ||
    result?.cancelled ||
    (result?.exitCode !== undefined && result?.exitCode !== 0) ||
    !out ||
    isInfraStatus ||
    infraErrPattern.test(errText)
  );

  if (isInfraError) {
    let reason = (isLimit && currentProvider === 'fallback') ? 'no model available' : null;
    if (isLimit && currentProvider === 'main' && config.tirionFallbackProfile === config.tirionProviderProfile && config.tirionFallbackModel === config.tirionModel) {
      reason = 'no model available: quota paused because fallback profile and model are identical to the main provider';
      const originalProviderEvidence = providerEvidence;
      const evidenceSource = [initialProviderStderr, originalProviderEvidence, result?.stderr, out?.error, out?.outcome?.reason]
        .find((value) => String(value ?? '').trim());
      const evidence = boundedEvidence(evidenceSource ?? '', 200);
      if (evidence) reason += ` (evidence: ${evidence})`;
    }
    if (!reason && tirionRunError) reason = `Tirion failed to run: ${boundedEvidence(tirionRunError.message ?? tirionRunError) ?? 'unknown error'}`;
    if (!reason) reason = boundedEvidence(out?.outcome?.reason || out?.error);
    if (!reason) {
      if (result?.exitCode !== undefined && result?.exitCode !== 0) {
        reason = `Tirion did not finish (exit ${result.exitCode}, status ${tirion.status})`;
      } else if (!out) {
        reason = 'Tirion produced no result JSON output';
      } else {
        reason = `Tirion execution error (${out?.outcome?.status ?? result?.status ?? 'failed'})`;
      }
    }
    const diagnostic = boundedEvidence([
      tirionRunError?.message, result?.error, out?.error, initialProviderStderr, result?.stderr, out?.outcome?.reason,
      out?.stop_reason, out?.stopReason, out?.statusReason,
    ].find((value) => String(value ?? '').trim()) ?? '');
    return {
      ...abandon(reason), tirion, providerLimit: isLimit, infra: true,
      ...(diagnostic ? { evidence: { diagnostic } } : {}),
    };
  }

  if (check.reason) return { ...abandon(check.reason), tirion, providerLimit: isLimit };

  if (pilotOriginal !== null) {
    const pilotCheck = validatePilotS7727({ issue, oldText: pilotOriginal, newText: readFileSync(join(config.targetDir, issue.file), 'utf8') });
    if (!pilotCheck.ok) return { ...abandon(pilotCheck.reason), tirion, providerLimit: isLimit };
  }

  ensureGitIdentity(run);
  run(['add', '--', issue.file]);
  run([
    'commit', '-q', '-m',
    `fix(${issue.rule}): ${issue.message} [${issue.file}:${issue.line}] ${COMMIT_MARKER}`,
  ]);
  const commit = run(['rev-parse', 'HEAD']).trim();
  const postCommitStatus = run(['status', '--porcelain', '--untracked-files=all']).trim();
  if (postCommitStatus) return { ...abandon('commit left tracked or untracked edits after hooks'), tirion, proof: 'dirty post-hook checkout' };
  const finalDiff = await validateCommitDiff({ git: run, baseCommit, commit, file: issue.file, maxChangedLines: config.maxChangedLines });
  if (!finalDiff.ok) return { ...abandon(finalDiff.reason), tirion, proof: 'unprovable committed diff' };
  if (pilotOriginal !== null) {
    const pilotCheck = validatePilotS7727({
      issue,
      oldText: String(run(['show', `${baseCommit}:${issue.file}`])),
      newText: String(run(['show', `${commit}:${issue.file}`])),
    });
    if (!pilotCheck.ok) return { ...abandon(pilotCheck.reason), tirion, proof: 'S7727 pilot diff rejected' };
  }
  return {
    ok: true,
    branch,
    ...finalDiff,
    tirion,
  };
}
