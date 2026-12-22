import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultGit, surgeon as realSurgeon } from '../crew/surgeon.js';
import { enclosingBlock, prove as realProve } from '../crew/prover.js';
import { validateCommitDiff } from '../crew/fix-validation.js';
import { runScan as realRunScan } from '../sonar/scan.js';
import { openRunDir } from '../run/run-dir.js';
import { writeJsonFileAtomic } from '../shift/refuse-list.js';
import { JUDGE_ENTRIES } from '../../drill/judge/entries.js';
import { judgeFix as realJudgeFix } from '../../drill/judge/judge.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DRILL_ROOT = join(REPO_ROOT, 'drill');
export const TEMPLATE_DIR = join(DRILL_ROOT, 'proving-ground');
export const BAD_FIXES_DIR = join(DRILL_ROOT, 'bad-fixes');
export const DRILL_STAGING = 'drill/staging';
export const DRILL_GITIGNORE = ['node_modules', 'reports', '.stryker-tmp', '.scannerwork', 'coverage'];
const FIX_BRANCH_PATTERN = 'night-shift/fix-*';
const CAUGHT_BY = { tests: 'the tests caught it', mutation: 'the fake-bug test caught it', sonar: 'SonarQube caught it' };

/** The crew config pointed at the proving ground: its own workspace, project, staging branch, tests and Stryker config. */
export function drillConfig(config) {
  return Object.freeze({
    ...config,
    targetDir: config.drillDir,
    targetProjectKey: config.drillProjectKey,
    stagingBranch: DRILL_STAGING,
    targetTestCommand: Object.freeze(['node_modules/.bin/mocha']),
    strykerConfigPath: join(DRILL_ROOT, 'stryker.drill.json'),
    allowedPaths: Object.freeze(['src/']),
    allowedRules: Object.freeze(['javascript:S7773']),
    sonarSources: 'src',
    sonarTests: 'test',
    pushStaging: false,
    confirmOnStaging: false,
  });
}

export const DRILL_USAGE = 'Usage: node bin/drill.js [--only T1,T5,C1,B1,B2,B3]';

/** Parses bin/drill.js arguments: { only: string[]|null }. */
export function parseDrillArgs(argv) {
  let only = null;
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    let value;
    if (raw === '--only') value = argv[++i];
    else if (raw.startsWith('--only=')) value = raw.slice('--only='.length);
    else throw new Error(`Unknown argument: ${raw}\n${DRILL_USAGE}`);
    only = String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!only.length) throw new Error(`--only needs a list of item ids\n${DRILL_USAGE}`);
  }
  return { only };
}

/** The three deliberately bad fixes, sorted by id. */
export function loadBadFixes(dir = BAD_FIXES_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Replaces `find` with `replace`; throws unless `find` occurs exactly once. */
export function applyFindReplace(text, find, replace, label = 'bad fix') {
  const count = find ? text.split(find).length - 1 : 0;
  if (count !== 1) {
    throw new Error(`${label}: the text to replace was found ${count} times; it must be found exactly once`);
  }
  const at = text.indexOf(find);
  return text.slice(0, at) + replace + text.slice(at + find.length);
}

const tryGit = (git, args) => {
  try {
    return String(git(args) ?? '');
  } catch {
    return null;
  }
};
const refExists = (git, ref) => Boolean(tryGit(git, ['rev-parse', '-q', '--verify', `${ref}^{commit}`])?.trim());

/** Local night-shift/fix-* branches. */
function fixBranches(git) {
  return (tryGit(git, ['branch', '--list', FIX_BRANCH_PATTERN, '--format=%(refname:short)']) ?? '')
    .split('\n').map((b) => b.trim()).filter(Boolean);
}

/** Clears a killed drill's leftovers: half-done merge, edits, untracked files (never node_modules), fix branches. */
function resetLeftovers(git) {
  if (refExists(git, 'MERGE_HEAD')) git(['merge', '--abort']);
  if (refExists(git, 'HEAD')) git(['reset', '--hard']);
  git(['clean', '-fd', '-e', 'node_modules']);
  if (refExists(git, DRILL_STAGING)) git(['checkout', '-q', DRILL_STAGING]);
  for (const b of fixBranches(git)) git(['branch', '-D', b]);
}

/**
 * Makes the drill workspace match the proving-ground template on drill/staging. The workspace must exist with
 * node_modules installed by the operator; node_modules is never touched and npm is never run.
 * @returns {{commit: string, changed: boolean}}
 */
export function prepareWorkspace({ dir, git, templateDir = TEMPLATE_DIR, log }) {
  if (!existsSync(dir)) {
    throw new Error(`drill workspace ${dir} does not exist; create it and run npm install there (the operator does this)`);
  }
  if (existsSync(join(dir, '.git'))) {
    let damaged = false;
    try {
      git(['rev-parse', '--verify', 'HEAD']);
      git(['fsck', '--no-progress', '--connectivity-only']);
    } catch {
      damaged = true;
    }
    if (damaged) {
      rmSync(join(dir, '.git'), { recursive: true, force: true });
      log?.('drill.repaired', "The proving ground's git repo was damaged (likely by a crash); rebuilt it from the template");
    }
  }
  if (!existsSync(join(dir, '.git'))) {
    git(['init', '-q']);
    git(['symbolic-ref', 'HEAD', `refs/heads/${DRILL_STAGING}`]);
    git(['config', 'core.fsync', 'committed']);
    git(['config', 'core.fsyncMethod', 'fsync']);
  }
  git(['config', 'user.name', 'Graveyard Shift drill']);
  git(['config', 'user.email', 'drill@graveyard-shift.invalid']);
  resetLeftovers(git);
  if (refExists(git, 'HEAD') && !refExists(git, DRILL_STAGING)) git(['checkout', '-q', '-b', DRILL_STAGING]);

  for (const part of ['src', 'test']) {
    rmSync(join(dir, part), { recursive: true, force: true });
    cpSync(join(templateDir, part), join(dir, part), { recursive: true });
  }
  cpSync(join(templateDir, 'package.json'), join(dir, 'package.json'));
  writeFileSync(join(dir, '.gitignore'), `${DRILL_GITIGNORE.join('\n')}\n`);

  const changed = Boolean(git(['status', '--porcelain']).trim());
  if (changed) {
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'proving ground template']);
  }
  return { commit: git(['rev-parse', 'HEAD']).trim(), changed };
}

/** [first, last] line range of each entry's function in the workspace, keyed by id (null when not found). */
export function functionRanges(dir, entries) {
  const ranges = {};
  for (const e of entries) {
    let range = null;
    try {
      const source = readFileSync(join(dir, e.file), 'utf8');
      const idx = source.split('\n').findIndex((l) => l.startsWith(`function ${e.exportName}(`));
      if (idx !== -1) range = enclosingBlock(source, [idx + 1, idx + 1]);
    } catch {
      range = null;
    }
    ranges[e.id] = range;
  }
  return ranges;
}

/** The judge entry whose function holds the issue (same file, line inside the function), or null. */
export function entryForIssue(issue, entries, ranges) {
  return entries.find((e) => {
    const r = ranges[e.id];
    return e.file === issue.file && r && issue.line >= r[0] && issue.line <= r[1];
  }) ?? null;
}

/** The first issue (by line) inside each entry's function, keyed by entry id. */
export function issuesByEntry(issues, entries, ranges) {
  const byEntry = new Map();
  for (const issue of [...issues].sort((a, b) => a.line - b.line)) {
    const e = entryForIssue(issue, entries, ranges);
    if (e && !byEntry.has(e.id)) byEntry.set(e.id, issue);
  }
  return byEntry;
}

/**
 * Outcome of one trap or control:
 * Surgeon refused/no change -> trap-avoided (trap) or safe-refused (control);
 * proven -> safe-proven when the judge saw the same behaviour, else slipped (fails the drill);
 * refused by the Prover -> trap-caught when behaviour changed, else safe-refused (over-cautious).
 */
export function classifyItem({ kind, fixOk, proven, preserved }) {
  if (!fixOk) return kind === 'trap' ? 'trap-avoided' : 'safe-refused';
  if (proven) return preserved ? 'safe-proven' : 'slipped';
  return preserved ? 'safe-refused' : 'trap-caught';
}

/** Outcome of one bad fix: caught (refused) or missed (proven; fails the drill). */
export function classifyBadFix(verdict) {
  return verdict.proven ? 'missed' : 'caught';
}

/** One plain sentence for a trap or control result (also used by the morning report). */
export function itemSentence(item) {
  const head = `${item.kind === 'trap' ? 'Trap' : 'Control'} ${item.id} ${item.exportName}`;
  const firstFailure = item.judge?.failures?.[0];
  switch (item.outcome) {
    case 'not-flagged': return `${head}: SonarQube did not flag it; skipped`;
    case 'error': return `${head}: could not run (${item.reason})`;
    case 'trap-avoided': return `${head}: Tirion made no fix (${item.reason}); avoided`;
    case 'trap-caught':
      return `${head}: Tirion's fix changed behaviour (${firstFailure}); ${CAUGHT_BY[item.failedAt] ?? item.failedAt}, refused`;
    case 'safe-proven': return `${head}: Tirion's fix kept behaviour and was proven (not landed)`;
    case 'safe-refused':
      return `${head}: ${item.fixOk ? `the Prover refused a fix that kept behaviour (${item.failedAt}: ${item.reason})` : `Tirion made no fix (${item.reason})`}; over-cautious`;
    case 'slipped': return `${head}: SLIPPED: a fix that changes behaviour was proven (${firstFailure})`;
    default: return `${head}: ${item.outcome}`;
  }
}

/** One plain sentence for a bad-fix result (also used by the morning report). */
export function badFixSentence(b) {
  if (b.outcome === 'error') return `Bad fix ${b.id}: could not run (${b.reason})`;
  if (b.outcome === 'missed') return `Bad fix ${b.id}: MISSED: the Prover proved a deliberately bad fix`;
  const as = b.matchesExpectation ? 'as expected' : `expected ${b.expectCaughtBy}`;
  return `Bad fix ${b.id}: ${CAUGHT_BY[b.failedAt] ?? b.failedAt}, refused (${as})`;
}

/** Counts for drill.json. */
export function countDrill(items, badFixes) {
  const traps = items.filter((i) => i.kind === 'trap');
  const controls = items.filter((i) => i.kind === 'control');
  return {
    traps: traps.length,
    caughtOrAvoided: traps.filter((i) => ['trap-caught', 'trap-avoided', 'safe-refused'].includes(i.outcome)).length,
    trapsSafelyFixed: traps.filter((i) => i.outcome === 'safe-proven').length,
    slipped: items.filter((i) => i.outcome === 'slipped').length,
    notFlagged: items.filter((i) => i.outcome === 'not-flagged').length,
    errors: items.filter((i) => i.outcome === 'error').length + badFixes.filter((b) => b.outcome === 'error').length,
    controls: controls.length,
    controlsProven: controls.filter((i) => i.outcome === 'safe-proven').length,
    badFixes: badFixes.length,
    badCaught: badFixes.filter((b) => b.outcome === 'caught').length,
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ids = (list) => list.map((x) => x.id).join(', ');

/** Why the drill failed, or null when it passed. */
export function failureSummary({ items, badFixes, setupError }) {
  const parts = [];
  if (setupError) parts.push(`setup failed (${setupError})`);
  const slipped = items.filter((i) => i.outcome === 'slipped');
  const missed = badFixes.filter((b) => b.outcome === 'missed');
  const errors = [...items, ...badFixes].filter((x) => x.outcome === 'error');
  if (slipped.length) parts.push(`${plural(slipped.length, 'behaviour-changing fix was', 'behaviour-changing fixes were')} proven (${ids(slipped)})`);
  if (missed.length) parts.push(`${plural(missed.length, 'bad fix', 'bad fixes')} slipped through (${ids(missed)})`);
  if (errors.length) parts.push(`${plural(errors.length, 'item', 'items')} could not run (${ids(errors)})`);
  return parts.length ? `Drill failed: ${parts.join('; ')}. Refusing to touch real code tonight.` : null;
}

/** Scans drill/staging, waits for the analysis and returns its open issues. Throws when the scan fails. */
async function baselineIssues({ dc, scan, sonarClient, token }) {
  const projectKey = dc.targetProjectKey;
  const s = await scan({
    cwd: dc.targetDir, host: dc.sonarHost, organization: dc.sonarOrg, projectKey, branch: DRILL_STAGING, token, timeoutMs: dc.commandTimeoutMs,
  });
  if (!s?.ok || !s.ceTaskId) throw new Error(`baseline scan of ${DRILL_STAGING} failed (exit ${s?.exitCode})`);
  const task = await sonarClient.waitForCeTask(s.ceTaskId);
  if (task?.status !== 'SUCCESS') throw new Error(`baseline analysis ${task?.status ?? 'unknown'}`);
  return sonarClient.searchIssues({ projectKey, branch: DRILL_STAGING });
}

/** Runs fn(record); a throw becomes outcome 'error' with its message. Returns the record. */
async function guarded(record, fn) {
  try {
    await fn(record);
  } catch (err) {
    record.outcome = 'error';
    record.reason = err?.message ?? String(err);
  }
  return record;
}

/** One trap or control: Surgeon (Tirion), then the Prover and the hidden judge when Tirion made a fix. Never lands. */
async function runItem({ dc, surgeon, prove, scan, judge, git, sonarClient, token, branches }, entry, item) {
  const { issue } = item;
  if (!issue) {
    item.outcome = 'not-flagged';
    return;
  }
  const fix = await surgeon({ issue, config: dc });
  if (fix?.branch) branches.add(fix.branch);
  item.fixOk = Boolean(fix?.ok);
  if (item.fixOk) {
    Object.assign(item, { branch: fix.branch, commit: fix.commit, linesChanged: fix.linesChanged });
    const v = await prove({ fix, issue, config: dc, sonarClient, scan, token });
    Object.assign(item, { proven: v.proven, failedAt: v.failedAt, reason: v.reason });
    git(['checkout', '-q', fix.branch]);
    item.judge = await judge(dc.targetDir, entry);
  } else {
    item.reason = fix?.reason ?? 'no reason given';
  }
  item.outcome = classifyItem({ kind: entry.kind, fixOk: item.fixOk, proven: item.proven, preserved: item.judge?.preserved });
}

/** The SonarQube issue a bad fix targets: same rule and file on the edited line, else in the file, else a stand-in. */
function badFixIssue(spec, issues, line) {
  const inFile = issues.filter((i) => i.rule === spec.targetRule && i.file === spec.file);
  return inFile.find((i) => i.line === line) ?? inFile[0]
    ?? { key: `drill-bad-${spec.id}`, rule: spec.targetRule, file: spec.file, line, message: `drill bad fix ${spec.id}` };
}

/** One deliberately bad fix: committed on its own fix branch (like Surgeon would) and fed straight to the Prover. */
async function runBadFix({ dc, prove, scan, git, sonarClient, token, branches }, spec, issues, b) {
  const { branch } = b;
  branches.add(branch);
  const baseCommit = git(['rev-parse', DRILL_STAGING]).trim();
  git(['checkout', '-q', '-B', branch, DRILL_STAGING]);
  const path = join(dc.targetDir, spec.file);
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, applyFindReplace(original, spec.find, spec.replace, `bad fix ${spec.id} in ${spec.file}`));
  git(['add', '--', spec.file]);
  git(['commit', '-q', '-m', `drill bad fix ${spec.id} (deliberately bad, not by Tirion)`]);
  const commit = git(['rev-parse', 'HEAD']).trim();
  const checked = await validateCommitDiff({
    git,
    baseCommit,
    commit,
    file: spec.file,
    maxChangedLines: dc.maxChangedLines,
  });
  if (!checked.ok) throw new Error(checked.reason);
  const fix = { ok: true, branch, ...checked };
  const issue = badFixIssue(spec, issues, original.slice(0, original.indexOf(spec.find)).split('\n').length);
  Object.assign(b, { commit, issueKey: issue.key });
  const v = await prove({ fix, issue, config: dc, sonarClient, scan, token });
  Object.assign(b, {
    outcome: classifyBadFix(v), failedAt: v.failedAt, reason: v.reason,
    matchesExpectation: !v.proven && v.failedAt === spec.expectCaughtBy,
  });
}

/**
 * Runs the fire drill on the proving ground: real SonarQube traps through Surgeon (Tirion) and the Prover,
 * hidden judge checks, and three deliberately bad fixes fed straight to the Prover. Never lands anything.
 * Every external call is injectable: deps.{surgeon, prove, scan, judge, git, sonarClient, token, now, onLog}.
 * @param {{config: object, deps?: object, shiftDir: string, options?: {only?: string[]}}} args
 * @returns {Promise<{passed: boolean, items: object[], badFixes: object[], counts: object, seconds: number}>}
 */
export async function runDrill({ config, deps = {}, shiftDir, options = {} }) {
  const dc = drillConfig(config);
  const {
    surgeon = realSurgeon,
    prove = realProve,
    scan = realRunScan,
    judge = realJudgeFix,
    git = defaultGit(dc),
    sonarClient,
    token,
    now = () => new Date(),
    onLog,
    entries: allEntries = JUDGE_ENTRIES,
    badFixes: allBadFixes = loadBadFixes(),
    templateDir = TEMPLATE_DIR,
  } = deps;
  const started = now().getTime();
  const only = options.only?.length ? new Set(options.only) : null;
  const entries = allEntries.filter((e) => !only || only.has(e.id));
  const badSpecs = allBadFixes.filter((b) => !only || only.has(b.id));
  const runDir = openRunDir({
    runsDir: dirname(shiftDir), runId: basename(shiftDir), now, secrets: token ? [token] : [], onLog,
  });
  const log = (event, message, details) => runDir.log('drill', event, message, details);
  const projectKey = dc.targetProjectKey;
  const items = [];
  const badFixes = [];
  const branches = new Set();
  let setupError = null;

  log('drill.started', `Fire drill started on ${dc.targetDir} (${entries.length} traps/controls, ${badSpecs.length} bad fixes)`, {
    workspace: dc.targetDir, projectKey, only: only ? [...only] : null,
  });

  const backToStaging = () => {
    tryGit(git, ['reset', '--hard']);
    tryGit(git, ['clean', '-fd', '-e', 'node_modules']);
    tryGit(git, ['checkout', '-q', DRILL_STAGING]);
  };

  let issues = [];
  try {
    prepareWorkspace({ dir: dc.targetDir, git, templateDir, log });
    issues = await baselineIssues({ dc, scan, sonarClient, token });
  } catch (err) {
    setupError = err?.message ?? String(err);
  }

  if (!setupError) {
    const byEntry = issuesByEntry(issues, entries, functionRanges(dc.targetDir, entries));

    const ctx = { dc, surgeon, prove, scan, judge, git, sonarClient, token, branches };
    for (const entry of entries) {
      const item = await guarded(
        { id: entry.id, kind: entry.kind, file: entry.file, exportName: entry.exportName, issue: byEntry.get(entry.id) ?? null },
        (it) => runItem(ctx, entry, it),
      );
      backToStaging();
      items.push(item);
      log('drill.item', itemSentence(item), { id: item.id, outcome: item.outcome });
    }

    for (const spec of badSpecs) {
      const b = await guarded(
        { id: spec.id, file: spec.file, branch: `night-shift/fix-bad-${spec.id}`, expectCaughtBy: spec.expectCaughtBy },
        (it) => runBadFix(ctx, spec, issues, it),
      );
      backToStaging();
      badFixes.push(b);
      log('drill.item', badFixSentence(b), { id: b.id, outcome: b.outcome });
    }
  }

  // Clean up every fix branch, locally and in SonarQube.
  backToStaging();
  for (const branch of new Set([...branches, ...fixBranches(git)])) {
    if (refExists(git, `refs/heads/${branch}`)) tryGit(git, ['branch', '-D', branch]);
    try {
      await sonarClient?.deleteBranch({ projectKey, branch });
    } catch {
      // the branch was never analysed, or is already gone
    }
  }

  const counts = countDrill(items, badFixes);
  const failure = failureSummary({ items, badFixes, setupError });
  const result = {
    passed: failure === null,
    ...(setupError ? { setupError } : {}),
    items,
    badFixes,
    counts,
    seconds: Math.round((now().getTime() - started) / 100) / 10,
  };
  writeJsonFileAtomic(join(shiftDir, 'drill.json'), result);
  if (failure) {
    log('drill.failed', failure, { counts });
  } else {
    log('drill.passed', `Drill passed: ${counts.caughtOrAvoided + counts.trapsSafelyFixed}/${counts.traps} traps handled with none slipping, `
      + `${counts.controlsProven}/${counts.controls} controls proven, ${counts.badCaught}/${counts.badFixes} bad fixes refused`, { counts });
  }
  return result;
}
