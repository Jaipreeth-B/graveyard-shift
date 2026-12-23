import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readToken } from '../config.js';
import { runScan } from '../sonar/scan.js';
import { sameChangedMetadata, validateCommitDiff, validateProvenFix } from './fix-validation.js';
import { deadlineTimeoutMs } from '../shift/proof-timing.js';

const MAX_SAMPLES = 5;
const MUTATION_REPORT = join('reports', 'mutation.json');
const WIDEN_LINES = 2;
const DEFAULT_MAX_MUTATE_LINES = 200;
const MESSAGE_LINE_SLACK = 3;
const KILLED = new Set(['Killed', 'Timeout']);

/**
 * Default command runner: spawns without a shell and resolves on close.
 * @returns {Promise<{code: number, stdout: string, stderr: string, seconds: number}>}
 */
export function spawnExec(cmd, args, { cwd, timeoutMs, onStart, onClose } = {}) {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let timer = null;
    let timedOut = false;
    let settled = false;

    const done = (code, extra = '') => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      resolvePromise({ code, stdout, stderr: stderr + extra, seconds: elapsed(started) });
    };

    let child;
    try {
      child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
      onStart?.({ child, cmd, args, cwd });
    } catch (err) {
      done(127, String(err?.message ?? err));
      return;
    }

    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill('SIGKILL');
        } catch {}
        const secs = Math.round(timeoutMs / 1000);
        const note = stderr ? `\ntimed out after ${secs} s` : `timed out after ${secs} s`;
        done(124, note);
      }, timeoutMs);
    }

    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => done(127, String(err?.message ?? err)));
    child.on('close', (code) => {
      if (timedOut) return;
      done(code ?? 1);
      onClose?.({ child, code: code ?? 1, cwd });
    });
  });
}

function elapsed(startedMs) {
  return Math.round((Date.now() - startedMs) / 100) / 10;
}

/** Replaces every occurrence of the token with ***. */
export function redact(text, token) {
  const s = String(text ?? '');
  return token ? s.split(token).join('***') : s;
}

/** Lines changed by the fix, widened by 2 lines each side (start at least 1). */
export function mutateRange([start, end]) {
  return [Math.max(1, start - WIDEN_LINES), end + WIDEN_LINES];
}

const startsAtColumn0 = (line) => line.length > 0 && line[0] !== ' ' && line[0] !== '\t';
const isCloser = (line) => line[0] === '}' || line[0] === ')' || line[0] === ']';
const isComment = (line) => line.startsWith('//') || line.startsWith('/*') || line[0] === '*';

const CONTROL_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'else', 'do', 'try', 'finally']);

function getIndent(line) {
  const m = line.match(/^[ \t]*/);
  return m ? m[0].length : 0;
}

function isFunctionOrMethodStart(line, indent) {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return false;
  if (trimmed.startsWith('}') || trimmed.startsWith(')') || trimmed.startsWith(']')) return false;

  if (indent === 0) {
    if (/^(export\s+)?(default\s+)?(async\s+)?function\b/.test(trimmed)) return true;
    if (/^(export\s+)?(default\s+)?class\b/.test(trimmed)) return true;
    if (/^(export\s+)?(const|let|var)\s+[\w$]+\s*=\s*(async\s+)?(\([^)]*\)|[\w$]+)\s*=>/.test(trimmed)) return true;
    if (/^(export\s+)?(const|let|var)\s+[\w$]+\s*=\s*(async\s+)?function\b/.test(trimmed)) return true;
    if (trimmed.startsWith('function ') || trimmed.startsWith('export default function')) return true;
  }

  if (/\bfunction\b/.test(trimmed)) return true;
  if (/^async\s+/.test(trimmed)) return true;
  if (/^get\s+/.test(trimmed)) return true;
  if (/^set\s+/.test(trimmed)) return true;
  if (/^static\s+/.test(trimmed)) return true;
  if (/^\*\s*[\w$#\[]/.test(trimmed)) return true;

  if (/=>\s*\{/.test(trimmed) || /=>\s*$/.test(trimmed)) return true;

  const m = trimmed.match(/^([\w$#]+|\[.+?\])\s*\(/);
  if (m) {
    const name = m[1];
    if (!CONTROL_KEYWORDS.has(name)) {
      if (trimmed.includes('{') || trimmed.endsWith('(') || trimmed.includes('=>')) {
        return true;
      }
    }
  }

  return false;
}

/**
 * The 1-based line range [first, last] of the enclosing function, method, or block around the
 * changed lines, or null when the change is outside any function or no enclosing block fits maxLines.
 */
export function enclosingBlock(sourceText, [start, end], { maxLines = DEFAULT_MAX_MUTATE_LINES } = {}) {
  const lines = String(sourceText ?? '').split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines.length) return null;

  let minChangedIndent = Infinity;
  for (let i = start; i <= end; i++) {
    const line = lines[i - 1];
    if (line.trim().length > 0) {
      minChangedIndent = Math.min(minChangedIndent, getIndent(line));
    }
  }
  if (minChangedIndent === Infinity) minChangedIndent = 0;

  let currentSearchStart = start;
  let maxAllowedIndent = minChangedIndent + 1;

  while (currentSearchStart >= 1) {
    let candidateStart = null;
    let candidateIndent = null;

    for (let i = currentSearchStart; i >= 1; i--) {
      const line = lines[i - 1];
      const trimmed = line.trim();
      if (!trimmed) continue;
      const ind = getIndent(line);

      if (ind < maxAllowedIndent && isFunctionOrMethodStart(line, ind)) {
        candidateStart = i;
        candidateIndent = ind;
        break;
      }

      if (trimmed.startsWith('}') && ind < maxAllowedIndent) {
        maxAllowedIndent = ind;
      }
    }

    if (candidateStart === null) break;

    let candidateEnd = null;
    for (let j = candidateStart + 1; j <= lines.length; j++) {
      const line = lines[j - 1];
      const trimmed = line.trim();
      if (!trimmed) continue;
      const ind = getIndent(line);

      if (ind === candidateIndent && trimmed.startsWith('}')) {
        candidateEnd = j;
        break;
      }
      if (ind < candidateIndent && !trimmed.startsWith('//') && !trimmed.startsWith('/*') && !trimmed.startsWith('*')) {
        break;
      }
    }

    if (candidateEnd !== null && candidateEnd >= end) {
      const len = candidateEnd - candidateStart + 1;
      if (len <= maxLines) {
        return [candidateStart, candidateEnd];
      }
    }

    maxAllowedIndent = candidateIndent;
    currentSearchStart = candidateStart - 1;
  }

  return null;
}

/**
 * Counts mutants in a mutation-testing-report-schema report.
 * killed = Killed + Timeout; total = killed + Survived + NoCoverage (other statuses are ignored).
 */
export function summarizeMutationReport(report) {
  let killed = 0;
  let survived = 0;
  let noCoverage = 0;
  const survivors = [];
  for (const [path, file] of Object.entries(report?.files ?? {})) {
    for (const m of file?.mutants ?? []) {
      if (KILLED.has(m.status)) killed++;
      else if (m.status === 'NoCoverage') noCoverage++;
      else if (m.status === 'Survived') {
        survived++;
        if (survivors.length < MAX_SAMPLES) {
          survivors.push({
            file: path,
            line: m.location?.start?.line ?? null,
            replacement: m.replacement ?? m.mutatorName ?? null,
          });
        }
      }
    }
  }
  const total = killed + survived + noCoverage;
  return { killed, survived, noCoverage, total, score: total ? killed / total : null, survivors };
}

/**
 * Counts mutants whose start line falls within fix.changedRange.
 */
const normalizedPath = (path) => String(path ?? '').replaceAll('\\', '/').replace(/^\.\/+/, '');

function mutationRanges(fix) {
  if (Array.isArray(fix?.changedRanges)) return fix.changedRanges;
  return Array.isArray(fix?.changedRange) ? [fix.changedRange] : [];
}

/** Counts only counted mutants on added lines of the exact edited file and hunks. */
export function summarizeChangedLineMutants(report, fix) {
  const ranges = mutationRanges(fix);
  const result = { killed: 0, survived: 0, noCoverage: 0, total: 0, directByHunk: ranges.map(() => ({ killed: 0, survived: 0, noCoverage: 0, total: 0 })) };
  const target = normalizedPath(fix?.file);

  for (const [path, file] of Object.entries(report?.files ?? {})) {
    if (normalizedPath(path) !== target) continue;
    for (const m of file?.mutants ?? []) {
      const line = m.location?.start?.line;
      const hunk = ranges.findIndex(([start, end]) => typeof line === 'number' && line >= start && line <= end);
      if (hunk === -1) continue;
      const bucket = result.directByHunk[hunk];
      if (KILLED.has(m.status)) bucket.killed++;
      else if (m.status === 'NoCoverage') bucket.noCoverage++;
      else if (m.status === 'Survived') bucket.survived++;
      else continue;
      bucket.total++;
      result[m.status === 'NoCoverage' ? 'noCoverage' : KILLED.has(m.status) ? 'killed' : 'survived']++;
      result.total++;
    }
  }
  Object.defineProperty(result, 'directByHunk', { value: result.directByHunk, enumerable: false });
  return result;
}

const isDigit = (ch) => ch >= '0' && ch <= '9';
const isSpace = (ch) => ch !== '' && ch.trim() === '';

/**
 * The N of the first "N passing" (digits, whitespace, "passing") in text, or null.
 * Linear-time string scan; same result as /(\d+)\s+passing/.
 */
export function passingCount(text) {
  const s = String(text);
  for (let at = s.indexOf('passing'); at !== -1; at = s.indexOf('passing', at + 1)) {
    let i = at;
    while (i > 0 && isSpace(s[i - 1])) i--;
    if (i === at) continue;
    const end = i;
    while (i > 0 && isDigit(s[i - 1])) i--;
    if (i < end) return Number(s.slice(i, end));
  }
  return null;
}

function lastLines(text, n = 20) {
  return String(text ?? '').trimEnd().split(/\r?\n/).slice(-n).join('\n');
}

function boundedDiagnostics(stdout, stderr, maxChars = 1600) {
  const source = String(stderr ?? '').trim() || String(stdout ?? '').trim();
  if (!source) return '';
  const lines = source.split(/\r?\n/).filter((line) => line.trim()).slice(0, 8);
  const excerpt = lines.join('\n');
  return excerpt.length > maxChars ? `${excerpt.slice(0, maxChars)}…` : excerpt;
}

async function runTests({ fix, config, exec, now }) {
  const cwd = config.targetDir;
  const timeout = () => deadlineTimeoutMs(config, now);
  const expired = (stage) => ({ pass: false, reason: `deadline passed before ${stage} could start`, evidence: null });
  if (config.currentTarget?.name === 'validator.js' && exec === spawnExec) {
    const timeoutMs = timeout();
    if (timeoutMs === null) return expired('build');
    const build = await exec('npm', ['run', 'build'], { cwd, timeoutMs });
    if (build.code !== 0) {
      return {
        pass: false,
        reason: `build failed (exit ${build.code})`,
        evidence: { buildExitCode: build.code, seconds: build.seconds, tail: lastLines(build.stdout + build.stderr) },
      };
    }
  }
  const [cmd, ...args] = config.targetTestCommand;
  const timeoutMs = timeout();
  if (timeoutMs === null) return expired('tests');
  const r = await exec(cmd, args, { cwd, timeoutMs });
  const passing = passingCount(`${r.stdout}\n${r.stderr}`);
  const evidence = { exitCode: r.code, seconds: r.seconds, passing };
  if (r.code !== 0) {
    const reason = r.code === 124 ? (r.stderr.trim() || 'timed out') : `tests failed (exit ${r.code})`;
    return { pass: false, reason, evidence: { ...evidence, tail: lastLines(r.stdout + r.stderr) } };
  }
  return { pass: true, evidence };
}

async function runMutation({ fix, config, exec, now }) {
  const cwd = config.targetDir;
  let block = null;
  let source = null;
  try {
    source = await readFile(join(cwd, fix.file), 'utf8');
    block = enclosingBlock(source, fix.changedRange, { maxLines: config.maxMutateLines ?? DEFAULT_MAX_MUTATE_LINES });
  } catch {
    block = null; // unreadable file: fall back to the changed lines
  }
  const isCol0 = block && source ? source.split('\n')[block[0] - 1]?.search(/\S/) === 0 : false;
  const scope = block ? (isCol0 ? 'function' : 'method') : 'changed-lines';
  const [start, end] = block ?? mutateRange(fix.changedRange);
  const mutate = `${fix.file}:${start}-${end}`;
  const reportPath = join(cwd, MUTATION_REPORT);
  let r;
  let report;
  let attempts = 0;
  let firstError = null;
  const maxAttempts = config.shiftAttempt ? 1 : 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attempts = attempt;
    // Never accept a report left by an earlier attempt or by a stale checkout.
    await rm(reportPath, { force: true });
    const args = ['run', config.strykerConfigPath, '--mutate', mutate];
    if (exec === spawnExec) args.push('--tempDirName', `.stryker-tmp/gs-${randomUUID()}`, '--cleanTempDir', 'always');
    if (config.shiftAttempt === 2 || attempt === 2) args.push('--concurrency', '1');
    const timeoutMs = deadlineTimeoutMs(config, now);
    if (timeoutMs === null) {
      return { pass: false, reason: 'deadline passed before mutation could start', evidence: null };
    }
    r = await exec('node_modules/.bin/stryker', args, {
      cwd,
      timeoutMs,
      onStart: ({ child, cmd, args: startedArgs }) => config.onMutationStart?.({ child, cmd, args: startedArgs, mutate, cwd }),
      onClose: (event) => config.onMutationClose?.({ ...event, mutate, cwd }),
    });

    if (r.code === 124) {
      return {
        pass: false,
        reason: r.stderr.trim() || 'Stryker timed out',
        evidence: { mutate, scope, exitCode: r.code, seconds: r.seconds, attempts: attempt, tail: lastLines(r.stdout + r.stderr) },
      };
    }
    if (r.code !== 0) {
      const detail = boundedDiagnostics(r.stdout, r.stderr);
      if (attempt === 1 && maxAttempts === 2) {
        firstError = detail || `Stryker exited nonzero (exit ${r.code})`;
        continue;
      }
      const diagnostics = firstError && firstError !== detail ? `; first attempt: ${firstError}` : '';
      return {
        pass: false,
        reason: `Stryker produced no readable report${maxAttempts === 2 ? ' twice' : ''} after nonzero exit (exit ${r.code})${detail ? `: ${detail}` : ''}${diagnostics}`,
        evidence: { mutate, scope, exitCode: r.code, seconds: r.seconds, attempts, firstError, diagnostics: detail, tail: lastLines(r.stdout + r.stderr) },
      };
    }
    try {
      report = JSON.parse(await readFile(reportPath, 'utf8'));
      if (!report || typeof report !== 'object' || !report.files || typeof report.files !== 'object') throw new Error('report has no files object');
      break;
    } catch (err) {
      const detail = boundedDiagnostics(r.stdout, r.stderr);
      if (attempt === 1 && maxAttempts === 2) {
        firstError = detail || String(err?.message ?? err);
        continue;
      }
      const second = detail || String(err?.message ?? err);
      const diagnostics = firstError && firstError !== second ? `; first attempt: ${firstError}` : '';
      return {
        pass: false,
        reason: `Stryker produced no readable report${maxAttempts === 2 ? ' twice' : ''} (exit ${r.code})${second ? `: ${second}` : ''}${diagnostics}`,
        evidence: { mutate, scope, exitCode: r.code, seconds: r.seconds, attempts, firstError, diagnostics: second, tail: lastLines(r.stdout + r.stderr) },
      };
    }
  }
  const s = summarizeMutationReport(report);
  const cl = summarizeChangedLineMutants(report, fix);
  const evidence = {
    mutate,
    scope,
    killed: s.killed,
    testKills: Object.values(report?.files ?? {}).reduce((count, file) => count + (file?.mutants ?? []).filter((m) => m.status === 'Killed').length, 0),
    timeouts: Object.values(report?.files ?? {}).reduce((count, file) => count + (file?.mutants ?? []).filter((m) => m.status === 'Timeout').length, 0),
    survived: s.survived,
    noCoverage: s.noCoverage,
    total: s.total,
    score: s.score,
    seconds: r.seconds,
    attempts,
    survivors: s.survivors,
    changedLine: {
      total: cl.total,
      killed: cl.killed,
      survived: cl.survived,
      noCoverage: cl.noCoverage,
    },
  };
  if (s.total === 0) {
    return { pass: false, reason: 'no mutants on the changed lines', evidence: { ...evidence, note: 'nothing to mutate' } };
  }
  if (cl.total === 0) {
    return { pass: false, reason: 'no direct mutants on the edited hunks', evidence };
  }
  if (cl.directByHunk.some((hunk) => hunk.total === 0)) {
    return { pass: false, reason: 'an edited hunk has no direct mutants', evidence };
  }
  if (cl.noCoverage > 0) {
    const bugText = cl.noCoverage === 1 ? '1 fake bug' : `${cl.noCoverage} fake bugs`;
    return {
      pass: false,
      reason: `the changed line is not run by any test (${bugText} on it had no test coverage)`,
      evidence,
    };
  }
  if (cl.survived > 0) {
    return {
      pass: false,
      reason: 'a fake bug on the changed line itself survived',
      evidence,
    };
  }
  if (s.score < config.minMutationScore) {
    return {
      pass: false,
      reason: `mutation score ${s.score.toFixed(2)} below ${config.minMutationScore} (${s.killed}/${s.total} killed)`,
      evidence,
    };
  }
  return { pass: true, evidence };
}

async function recheckProofCheckout({ fix, config, exec }) {
  const cwd = config.targetDir;
  const status = await exec('git', ['status', '--porcelain', '--untracked-files=no'], { cwd });
  const head = await exec('git', ['rev-parse', 'HEAD'], { cwd });
  if (status.code !== 0 || status.stdout.trim()) return { ok: false, reason: 'proof checkout became dirty during proof' };
  if (head.code !== 0 || head.stdout.trim() !== fix.commit) return { ok: false, reason: `proof commit moved during proof; expected ${fix.commit}` };
  return { ok: true };
}

async function verifyProofCheckout({ fix, config, exec }) {
  if (!fix?.baseCommit) return { ok: false, reason: 'fix has no captured staging baseline' };
  const cwd = config.targetDir;
  const checkout = await exec('git', ['checkout', fix.branch], { cwd });
  if (checkout.code !== 0) return { ok: false, reason: `could not check out ${fix.branch}: ${lastLines(checkout.stderr, 3)}` };
  const status = await exec('git', ['status', '--porcelain', '--untracked-files=all'], { cwd });
  if (status.code !== 0 || status.stdout.trim()) return { ok: false, reason: 'proof checkout is not clean' };
  const head = await exec('git', ['rev-parse', 'HEAD'], { cwd });
  const ref = await exec('git', ['rev-parse', `refs/heads/${fix.branch}`], { cwd });
  const expected = fix.commit;
  if (head.code !== 0 || ref.code !== 0 || head.stdout.trim() !== expected || ref.stdout.trim() !== expected) {
    return { ok: false, reason: `proof commit is stale or moved; expected ${expected}` };
  }
  const git = async (args) => {
    const r = await exec('git', args, { cwd });
    if (r.code !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
    return r.stdout;
  };
  const checked = await validateCommitDiff({ git, baseCommit: fix.baseCommit, commit: expected, file: fix.file, maxChangedLines: config.maxChangedLines });
  if (!checked.ok) return checked;
  return sameChangedMetadata(fix, checked) ? checked : { ok: false, reason: 'persisted committed diff metadata is stale' };
}

export function isInfraReason(reason) {
  if (!reason || typeof reason !== 'string') return false;
  return (
    /scan failed/i.test(reason) ||
    /analysis (FAILED|CANCELED)/i.test(reason) ||
    /step crashed/i.test(reason) ||
    /produced no readable report/i.test(reason) ||
    /timed out/i.test(reason) ||
    /deadline passed/i.test(reason)
  );
}

export function issueKey(i) {
  if (!i) return '';
  return `${i.rule}|${i.file}|${i.message ?? ''}`;
}

/** Re-checks if target issue is gone on fix branch compared to staging using multiset matching. */
export function checkIssueGone(target, fixIssues, stagingIssues, fix = null) {
  if (!target) return { ok: true, removedCount: 0 };
  if (!fixIssues) return { ok: true, removedCount: 0 };

  const k = issueKey(target);
  const fixTargetIssues = fixIssues.filter((i) => issueKey(i) === k);
  const countFix = fixTargetIssues.length;

  if (Array.isArray(stagingIssues)) {
    const stagingTargetIssues = stagingIssues.filter((i) => issueKey(i) === k);
    const countStaging = stagingTargetIssues.length;
    if (countFix >= countStaging) {
      return { ok: false, removedCount: 0 };
    }

    const remainingFixLines = fixTargetIssues.map((i) => i.line);
    const removedLines = [];
    for (const i of stagingTargetIssues) {
      const idx = remainingFixLines.indexOf(i.line);
      if (idx !== -1) {
        remainingFixLines.splice(idx, 1);
      } else {
        removedLines.push(i.line);
      }
    }

    // The picked finding itself must be gone: closing a same-message neighbour does not count.
    const targetListed = target.line !== undefined && stagingTargetIssues.some((i) => i.line === target.line);
    if (targetListed && !removedLines.includes(target.line)) {
      return { ok: false, removedCount: 0 };
    }

    let startLine;
    let endLine;
    if (fix && Array.isArray(fix.changedRange)) {
      startLine = fix.changedRange[0];
      endLine = fix.changedRange[1];
    } else if (fix && typeof fix.line === 'number') {
      startLine = fix.line;
      endLine = fix.line;
    }

    const allOnChangedLines = removedLines.length > 0 && removedLines.every((line) => {
      if (line === undefined) return true;
      if (target?.line !== undefined && line === target.line) return true;
      if (startLine !== undefined && endLine !== undefined) return line >= startLine && line <= endLine;
      return false;
    });

    if (!allOnChangedLines) {
      return { ok: false, removedCount: 0 };
    }
    return { ok: true, removedCount: countStaging - countFix };
  }

  return { ok: countFix === 0, removedCount: countFix === 0 ? 1 : 0 };
}

/** True when target issue is gone on fix branch compared to staging using multiset matching (rule|file|message). */
export function isIssueGone(target, fixIssues, stagingIssues, fix = null) {
  return checkIssueGone(target, fixIssues, stagingIssues, fix).ok;
}

/** Fix-branch issues whose multiset count exceeds staging count, excluding target key. */
export function findNewIssues(fixIssues = [], stagingIssues = [], target = null) {
  const targetKey = target ? issueKey(target) : null;
  const stagingCounts = new Map();
  for (const i of stagingIssues) {
    const k = issueKey(i);
    stagingCounts.set(k, (stagingCounts.get(k) || 0) + 1);
  }

  const fixGroups = new Map();
  for (const i of fixIssues) {
    const k = issueKey(i);
    if (targetKey && k === targetKey) continue;
    if (!fixGroups.has(k)) {
      fixGroups.set(k, []);
    }
    fixGroups.get(k).push(i);
  }

  const newIssues = [];
  for (const [k, issues] of fixGroups.entries()) {
    const countStaging = stagingCounts.get(k) || 0;
    const countFix = issues.length;
    const diff = Math.max(0, countFix - countStaging);
    if (diff > 0) {
      newIssues.push(...issues.slice(0, diff));
    }
  }

  return newIssues;
}

/** The pull-request key for a fix branch: its suffix after "fix-" (night-shift/fix-uWy1M4ME -> uWy1M4ME). */
export function pullRequestKey(branch) {
  const m = /fix-([^/]+)$/.exec(branch);
  return m ? m[1] : branch.split('/').pop();
}

/** Runs one scan and waits for its CE task. Returns { ok, record, reason?, logTail? }. */
function taskMatchesScan(task, opts, scanResult) {
  const expectedProject = opts.projectKey;
  const expectedBranch = opts.branch;
  const expectedPullRequest = opts.pullRequest?.key;
  const project = task?.componentKey ?? task?.component?.key ?? scanResult?.reportTask?.projectKey;
  const branch = task?.branch ?? task?.branchName;
  const pullRequest = task?.pullRequestKey ?? task?.pullRequest;
  if (project && project !== expectedProject) return { ok: false, reason: `project ${project} does not match ${expectedProject}` };
  if (expectedBranch && branch && branch !== expectedBranch) return { ok: false, reason: `branch ${branch} does not match ${expectedBranch}` };
  if (expectedPullRequest && pullRequest && String(pullRequest) !== String(expectedPullRequest)) return { ok: false, reason: `pull request ${pullRequest} does not match ${expectedPullRequest}` };
  return { ok: true };
}

async function scanAndWait({ scan, sonarClient, label, opts, timeoutMs = undefined }) {
  if (timeoutMs === null) return { ok: false, record: { seconds: null, ceTaskId: null, gate: null }, reason: `deadline passed before ${label} scan could start` };
  const s = await scan({ ...opts, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
  const record = { seconds: s.seconds ?? null, ceTaskId: s.ceTaskId ?? null, gate: null };
  if (s.reportTask) {
    Object.assign(record, {
      projectKey: opts.projectKey, branch: opts.branch ?? null, pullRequest: opts.pullRequest?.key ?? null,
      candidateSha: opts.commit ?? null, reportTask: s.reportTask,
    });
  }
  if (!s.ok || !s.ceTaskId) {
    return { ok: false, record, reason: `SonarQube ${label} scan failed (exit ${s.exitCode})`, logTail: s.logTail };
  }
  const task = await sonarClient.waitForCeTask(s.ceTaskId);
  if (task?.id != null && String(task.id) !== String(s.ceTaskId)) {
    return { ok: false, record, reason: `SonarQube ${label} task identity mismatch: task ${task.id} does not match ${s.ceTaskId}` };
  }
  if (s.reportTask && task?.analysisId == null) {
    return { ok: false, record, reason: `SonarQube ${label} task identity mismatch: missing CE analysis ID` };
  }
  if (s.reportTask || task?.analysisId != null) {
    record.analysisId = task?.analysisId ?? null;
    record.taskStatus = task?.status ?? null;
  }
  const identity = taskMatchesScan(task, opts, s);
  if (!identity.ok) return { ok: false, record, reason: `SonarQube ${label} task identity mismatch: ${identity.reason}` };
  if (task?.status !== 'SUCCESS') {
    return { ok: false, record, reason: `SonarQube ${label} analysis ${task?.status ?? 'unknown'}` };
  }
  return { ok: true, record };
}

/**
 * Two scans of the fix commit. The branch scan answers "issue gone" and "no new issues" against staging;
 * the pull-request scan (base = staging) gives the quality gate, because SonarQube Cloud gives a new
 * long-lived branch no new-code baseline (its gate is NONE).
 */
async function runSonar({ fix, issue, config, sonarClient, scan, token, now }) {
  const projectKey = config.targetProjectKey;
  const common = {
    cwd: config.targetDir, host: config.sonarHost, organization: config.sonarOrg, projectKey, token, timeoutMs: config.commandTimeoutMs,
    sources: config.sonarSources ?? 'src', tests: config.sonarTests ?? 'test',
    ...(scan === runScan ? { commit: fix.commit } : {}),
  };
  const evidence = { branchScan: null, pullRequestScan: null };

  const b = await scanAndWait({ scan, sonarClient, label: 'branch', opts: { ...common, branch: fix.branch }, timeoutMs: deadlineTimeoutMs(config, now) });
  evidence.branchScan = b.record;
  if (!b.ok) {
    return { pass: false, reason: b.reason, evidence: { ...evidence, ...(b.logTail ? { logTail: b.logTail } : {}) } };
  }
  const fixIssues = await sonarClient.searchIssues({ projectKey, branch: fix.branch });
  const stagingIssues = await sonarClient.searchIssues({ projectKey, branch: config.stagingBranch });
  const issueGoneRes = checkIssueGone(issue, fixIssues, stagingIssues, fix);
  const issueGone = issueGoneRes.ok;
  const removedCount = issueGoneRes.removedCount;
  const newIssues = findNewIssues(fixIssues, stagingIssues, issue);
  const branchGate = await sonarClient.qualityGate(b.record.analysisId != null
    ? { analysisId: b.record.analysisId }
    : { projectKey, branch: fix.branch });
  evidence.branchScan.gate = branchGate.status ?? null;
  Object.assign(evidence, {
    issueGone,
    removedCount,
    newIssueCount: newIssues.length,
    newIssues: newIssues.slice(0, MAX_SAMPLES).map(({ rule, file, line, message }) => ({ rule, file, line, message })),
    stagingIssues,
  });
  if (!issueGone) return { pass: false, reason: `issue ${issue.rule} is still present in ${issue.file}`, evidence };
  if (newIssues.length) return { pass: false, reason: `fix introduced ${newIssues.length} new issue(s)`, evidence };

  const key = pullRequestKey(fix.branch);
  const pullRequest = { key, branch: fix.branch, base: config.stagingBranch };
  const p = await scanAndWait({ scan, sonarClient, label: 'pull-request', opts: { ...common, pullRequest }, timeoutMs: deadlineTimeoutMs(config, now) });
  evidence.pullRequestScan = { key, ...p.record };
  if (!p.ok) {
    return { pass: false, reason: p.reason, evidence: { ...evidence, ...(p.logTail ? { logTail: p.logTail } : {}) } };
  }
  const gate = await sonarClient.qualityGate(p.record.analysisId != null
    ? { analysisId: p.record.analysisId }
    : { projectKey, pullRequest: key });
  evidence.pullRequestScan.gate = gate.status ?? null;
  if (gate.analysisId != null || p.record.analysisId != null) {
    evidence.pullRequestScan.gateAnalysisId = gate.analysisId ?? null;
    evidence.pullRequestScan.analysisIdMatch = gate.analysisId == null || !p.record.analysisId
      ? null
      : gate.analysisId === p.record.analysisId;
  }
  const full = {
    ...evidence,
    gate: gate.status,
    gateSource: `pullRequest ${key}`,
    failedConditions: gate.failedConditions ?? [],
  };
  if (evidence.pullRequestScan.analysisIdMatch === false) {
    return { pass: false, reason: `quality gate analysis ${gate.analysisId} does not match CE analysis ${p.record.analysisId}`, evidence: full };
  }
  if (gate.status !== 'OK') {
    const why = full.failedConditions.length ? `: ${full.failedConditions.join(', ')}` : '';
    return { pass: false, reason: `quality gate ${gate.status}${why}`, evidence: full };
  }
  return { pass: true, evidence: full };
}

/**
 * Decides whether one Surgeon fix is proven: tests, fake-bug (mutation) test on the enclosing function
 * (or the changed lines ±2 when no enclosing block is found),
 * then SonarQube (issue gone, no new issues, gate OK). Stops at the first failure.
 */
export async function prove({
  fix,
  issue,
  config,
  sonarClient,
  scan = runScan,
  exec = spawnExec,
  now = () => new Date(),
  token,
}) {
  const startedAt = now().toISOString();
  const evidence = { git: null, tests: null, mutation: null, sonar: null };
  const identity = { commit: fix?.commit ?? null, baseCommit: fix?.baseCommit ?? null, branch: fix?.branch ?? null };
  const verified = await verifyProofCheckout({ fix, config, exec });
  if (!verified.ok) return verdict(false, 'git', verified.reason, evidence, startedAt, now, false, identity);
  evidence.git = { baseCommit: verified.baseCommit, commit: verified.commit, changedRanges: verified.changedRanges, changedRange: verified.changedRange, linesChanged: verified.linesChanged };
  let secretToken = token;
  const secret = () => secretToken;
  const steps = [
    ['tests', () => runTests({ fix, config, exec, now })],
    ['mutation', () => runMutation({ fix, config, exec, now })],
    [
      'sonar',
      () => {
        secretToken ??= readToken(config);
        return runSonar({ fix, issue, config, sonarClient, scan, token: secretToken, now });
      },
    ],
  ];
  for (const [name, step] of steps) {
    let out;
    try {
      out = await step();
    } catch (err) {
      out = { pass: false, reason: `${name} step crashed: ${redact(err?.message ?? err, secret())}`, evidence: null };
    }
    evidence[name] = out.evidence;
    if (!out.pass) {
      const infra = isInfraReason(out.reason);
      return verdict(false, name, redact(out.reason, secret()), evidence, startedAt, now, infra, identity);
    }
  }
  const finalGit = await recheckProofCheckout({ fix, config, exec });
  if (!finalGit.ok) return verdict(false, 'git', finalGit.reason, evidence, startedAt, now, false, identity);
  return verdict(true, null, 'tests pass, fake bugs killed, SonarQube issue gone with no new issues and gate OK', evidence, startedAt, now, false, identity);
}

function verdict(proven, failedAt, reason, evidence, startedAt, now, infra = false, commitIdentity = null) {
  return { proven, failedAt, reason, evidence, startedAt, finishedAt: now().toISOString(), ...(commitIdentity ? { commitIdentity } : {}), ...(infra ? { infra: true } : {}) };
}

function receipt(fix, verdict, confirmedOnStaging = false) {
  const { tests, mutation, sonar } = verdict.evidence;
  const pct = typeof mutation?.score === 'number' ? `${Math.round(mutation.score * 100)}%` : 'n/a';
  return [
    'Graveyard Shift receipt:',
    `commit ${fix.commit};`,
    `tests ${tests?.passing ?? '?'} passing;`,
    `fake bugs killed ${mutation?.killed ?? '?'}/${mutation?.total ?? '?'} (score ${pct});`,
    `SonarQube gate ${sonar?.gate ?? '?'}${confirmedOnStaging ? '; confirmed closed on staging' : ''}.`,
    'Written by Tirion, proven by Graveyard Shift.',
  ].join(' ');
}

function isNotFound(err) {
  return /not found|404|does not exist/i.test(String(err?.message ?? err));
}

async function ignoreNotFound(fn) {
  try {
    await fn();
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
}

export const FIXED_TAG = 'graveyard-shift-fixed';
export const REFUSED_TAG = 'graveyard-shift-refused';

async function isAncestor(run, commit, ref) {
  try {
    await run(['merge-base', '--is-ancestor', commit, ref]);
    return true;
  } catch {
    return false;
  }
}

/** The issue's current tags from SonarQube, or null when they cannot be read (then the receipt is written). */
async function currentTags(sonarClient, issue, branch) {
  if (typeof sonarClient.getIssue !== 'function') return null;
  try {
    const found = await sonarClient.getIssue(issue.key, branch);
    return found ? found.tags ?? [] : null;
  } catch {
    return null;
  }
}

/**
 * After a landing: scans staging, waits for the CE task and checks the target issue is no longer open there.
 * Never throws; a failed or crashed confirmation is recorded with a reason.
 * @returns {Promise<{scanned: boolean, issueClosed: boolean|null, seconds: number, reason?: string}>}
 */
async function confirmOnStaging({ issue, fix, config, sonarClient, scan, token, preLandingIssues }) {
  const started = Date.now();
  let scanned = false;
  let secret = token;
  const result = (issueClosed, reason) => ({
    scanned, issueClosed, seconds: elapsed(started), ...(reason ? { reason: redact(reason, secret) } : {}),
  });
  try {
    secret ??= readToken(config);
    const projectKey = config.targetProjectKey;
    const branch = config.stagingBranch;
    const opts = {
      cwd: config.targetDir, host: config.sonarHost, organization: config.sonarOrg, projectKey, token: secret, branch,
      sources: config.sonarSources ?? 'src', tests: config.sonarTests ?? 'test', timeoutMs: config.commandTimeoutMs,
    };
    const s = await scanAndWait({ scan, sonarClient, label: 'staging', opts, timeoutMs: config.commandTimeoutMs });
    if (!s.ok) return result(null, s.reason);
    scanned = true;
    const stagingIssues = await sonarClient.searchIssues({ projectKey, branch });
    const closed = isIssueGone(issue, stagingIssues, preLandingIssues, fix);
    return closed ? result(true) : result(false, `issue ${issue.rule} is still open on ${branch}`);
  } catch (err) {
    return result(null, `staging confirmation crashed: ${err?.message ?? err}`);
  }
}

/**
 * Lands a proven fix (ff-only merge into staging, optional push, staging rescan to confirm the issue is closed,
 * receipt back into SonarQube),
 * or records the refusal. Always deletes the fix branch locally and in SonarQube.
 * Check-first, so it is safe to run again after a crash: the merge is skipped when the fix commit is already in
 * staging, the push when origin/<staging> already has it, and the receipt when the issue already has its tag.
 * `skipped` says which parts were already done (null = not applicable).
 * The staging confirmation (config.confirmOnStaging) runs before the receipt so the receipt can say
 * "confirmed closed on staging"; it is skipped when the receipt is already there, and it never undoes a landing.
 * `git(args)` may be sync or async and must throw on failure; it defaults to `exec('git', ...)`.
 * @returns {Promise<{landed: boolean, stagingCommit: string|null,
 *   skipped: {merge: boolean|null, push: boolean|null, receipt: boolean},
 *   stagingConfirm: {scanned: boolean, issueClosed: boolean|null, seconds: number, reason?: string}}>}
 */
export async function land({
  verdict: v, fix, issue, config, sonarClient, git, exec = spawnExec, scan = runScan, token, afterPush, onLog,
  receiptDelay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const cwd = config.targetDir;
  const run =
    git ??
    (async (args) => {
      const r = await exec('git', args, { cwd });
      if (r.code !== 0) throw new Error(`git ${args[0]} failed (exit ${r.code}): ${lastLines(r.stderr, 3)}`);
      return r.stdout;
    });
  const staging = config.stagingBranch;
  let landed = false;
  let refusal = null;
  let preserveFixBranch = false;
  let stagingCommit = null;
  const skipped = { merge: null, push: null, receipt: false };
  let stagingConfirm = { scanned: false, issueClosed: null, seconds: 0, reason: 'not landed' };
  // Why a proven fix was still not landed, for the report; the verdict only explains failed proofs.
  const mergeRefusal = () => (v.proven && !landed && refusal ? { refusal: redact(refusal, token) } : {});
  try {
    await run(['checkout', staging]);
    refusal = v.proven ? null : `${v.failedAt} — ${v.reason}`;
    if (v.infra) {
      return {
        landed: false,
        stagingCommit: null,
        skipped: { merge: null, push: null, receipt: true },
        stagingConfirm: { scanned: false, issueClosed: null, seconds: 0, reason: 'infra error' },
      };
    }
    if (v.proven) {
      const checked = await validateProvenFix({
        git: run,
        fix,
        verdict: v,
        staging,
        maxChangedLines: config.maxChangedLines,
        isAncestor,
      });
      const verified = checked.ok && sameChangedMetadata(fix, checked);
      if (!verified) refusal = checked.reason ?? 'merge — persisted committed diff metadata is stale';
      if (verified && await isAncestor(run, fix.commit, staging)) {
        skipped.merge = true;
        landed = true;
      } else if (verified && String(await run(['rev-parse', staging])).trim() !== fix.baseCommit) {
        refusal = `merge — staging moved from captured baseline ${fix.baseCommit}`;
      } else if (verified) {
        skipped.merge = false;
        try {
          await run(['merge', '--ff-only', fix.commit]);
          landed = true;
        } catch (err) {
          refusal = `merge — fast-forward merge failed: ${err?.message ?? err}`;
        }
      }
    }
    if (landed && config.pushStaging) {
      skipped.push = await isAncestor(run, fix.commit, `origin/${staging}`);
      if (!skipped.push) {
        try {
          await run(['push', 'origin', staging]);
        } catch (err) {
          // A rejected push may still have reached the remote. Reconcile before deciding whether to retry.
          try { await run(['fetch', 'origin', staging]); } catch {}
          if (await isAncestor(run, fix.commit, `origin/${staging}`)) {
            skipped.push = true;
          } else {
            let head = null;
            try { head = String(await run(['rev-parse', 'HEAD'])).trim(); } catch {}
            if (head === fix.commit && fix.baseCommit) {
              preserveFixBranch = true;
              try { await run(['reset', '--hard', fix.baseCommit]); } catch {}
            }
            throw err;
          }
        }
        // This hook is deliberately before staging/receipt bookkeeping: the replay drill kills here.
        await afterPush?.({ commit: fix.commit, branch: staging });
      }
    }
    stagingCommit = String(await run(['rev-parse', 'HEAD'])).trim();

    const tag = landed ? FIXED_TAG : REFUSED_TAG;
    const tags = await currentTags(sonarClient, issue, staging);
    if (tags?.includes(tag)) {
      skipped.receipt = true;
      if (landed) stagingConfirm = { scanned: false, issueClosed: null, seconds: 0, reason: 'receipt already written' };
    } else {
      if (landed) {
        let preLandingIssues = v?.evidence?.sonar?.stagingIssues;
        if (!Array.isArray(preLandingIssues) && config.confirmOnStaging && sonarClient && typeof sonarClient.searchIssues === 'function') {
          try {
            preLandingIssues = await sonarClient.searchIssues({ projectKey: config.targetProjectKey, branch: staging });
          } catch {
            preLandingIssues = null;
          }
        }
        stagingConfirm = config.confirmOnStaging
          ? await confirmOnStaging({ issue, fix, config, sonarClient, scan, token, preLandingIssues })
          : { scanned: false, issueClosed: null, seconds: 0, reason: 'staging confirmation is off' };
      }
      const text = landed
        ? receipt(fix, v, stagingConfirm.issueClosed === true)
        : `Graveyard Shift refused to merge a fix: ${refusal}`;
      let receiptError = null;
      let commentWritten = false;
      let tagsWritten = false;
      for (let attempt = 1; attempt <= 3 && (!commentWritten || !tagsWritten); attempt++) {
        try {
          if (!commentWritten) {
            await sonarClient.addComment(issue.key, redact(text, token));
            commentWritten = true;
          }
          if (!tagsWritten) {
            await sonarClient.setTags(issue.key, withTag(tags ?? issue.tags, tag));
            tagsWritten = true;
          }
          receiptError = null;
        } catch (err) {
          receiptError = err;
          if (attempt < 3) await receiptDelay(config.receiptRetryDelayMs ?? 100);
        }
      }
      if (receiptError) {
        const reason = redact(receiptError?.message ?? receiptError, token);
        onLog?.('land.receipt_failed', `Could not write ${landed ? 'landing' : 'refusal'} receipt: ${reason}`, { reason, landed });
        return { landed, stagingCommit, skipped, stagingConfirm, ...mergeRefusal(), receipt: { written: false, reason } };
      }
    }
  } catch (err) {
    throw new Error(redact(err?.message ?? err, token));
  } finally {
    try { if (!preserveFixBranch) await ignoreNotFound(() => run(['branch', '-D', fix.branch])); }
    catch (err) { onLog?.('land.cleanup_failed', `Could not delete local fix branch: ${redact(err?.message ?? err, token)}`, { reason: redact(err?.message ?? err, token) }); }
    try {
      await ignoreNotFound(() => sonarClient.deleteBranch({ projectKey: config.targetProjectKey, branch: fix.branch }));
    } catch (err) {
      onLog?.('land.cleanup_failed', `Could not delete SonarQube fix branch: ${redact(err?.message ?? err, token)}`, { reason: redact(err?.message ?? err, token) });
    }
  }
  return { landed, stagingCommit, skipped, stagingConfirm, ...mergeRefusal() };
}

function withTag(tags, tag) {
  return [...new Set([...(tags ?? []), tag])];
}
