import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMIT_MARKER } from '../crew/surgeon.js';
import { badFixSentence, failureSummary, itemSentence } from '../drill/drill.js';
import { isPathAllowed, loadConfig } from '../config.js';
import { openCrewMemory } from '../crew/memory.js';
import { readForecastFile } from './forecast-file.js';

/** Shift-log (and fix-log) events that make the incident timeline. */
export const INCIDENT_EVENTS = Object.freeze([
  'drill.kill', 'supervisor.restart', 'supervisor.sweep', 'shift.stale_lock', 'shift.resumed', 'shift.crew_error',
  'land.reconciled', 'land.unconfirmed', 'land.receipt_failed', 'shift.fallback', 'shift.connection_lost', 'shift.connection_back',
]);
const FIX_LOG_INCIDENTS = new Set(['land.reconciled', 'land.unconfirmed', 'land.receipt_failed']);

export const RULES = Object.freeze({
  marker: 'Every code change written by Tirion',
  proven: 'Nothing merged without tests + fake-bug test + SonarQube passing',
  small: 'One file, small diff',
  srcOnly: 'No edits to tests, config or dependencies',
  allowedPaths: 'Only allowed paths touched',
  callCap: 'Tirion call cap respected',
  fallbackBudget: 'Fallback budget respected',
  noMain: 'Never merged to main',
  kills: 'Planned kills labelled',
  unplannedCrashes: 'Unplanned crashes (reported, not hidden)',
});

const FIX_FOLDER = /^fix-(\d+)$/;

function readJson(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

function forecastFacts(shiftDir, fixes) {
  const source = readForecastFile(shiftDir);
  if (!source) return null;
  const issueMap = new Map();
  const targetRows = source.targets.map(({ name, issues }) => {
    const row = { name, provable: 0, weak: 0, impossible: 0, tried: 0, proven: 0 };
    for (const [key, issue] of Object.entries(issues)) {
      issueMap.set(key, { ...issue, target: name });
      row[issue.verdict] += 1;
    }
    return row;
  });
  const accuracy = { provable: { tried: 0, proven: 0, refused: 0, notFinished: 0 }, weak: { tried: 0, proven: 0, refused: 0, notFinished: 0 }, unknown: { tried: 0, proven: 0, refused: 0, notFinished: 0 } };
  const provableRefused = [];
  for (const fix of fixes) {
    const key = fix.issue?.key;
    if (!key) continue;
    const forecast = issueMap.get(key);
    const kind = forecast?.verdict ?? 'unknown';
    const a = accuracy[kind];
    a.tried += 1;
    const proven = fix.outcome === 'proven' || fix.landed;
    if (proven) a.proven += 1;
    else if (fix.outcome === 'refused') a.refused += 1;
    else a.notFinished += 1;
    const target = targetRows.find((row) => row.name === (fix.target ?? forecast?.target));
    if (target) {
      target.tried += 1;
      if (proven) target.proven += 1;
    }
    if (forecast?.verdict === 'provable' && fix.outcome === 'refused') provableRefused.push({ target: fix.target ?? forecast.target, file: fix.issue.file, line: fix.issue.line, reason: fix.reason ?? 'no reason saved' });
  }
  return { measuredAt: source.measuredAt, minMutationScore: source.minMutationScore, openIssues: issueMap.size, counts: Object.fromEntries(['provable', 'weak', 'impossible'].map((kind) => [kind, targetRows.reduce((sum, row) => sum + row[kind], 0)])), targets: targetRows, accuracy, provableRefused };
}

function readLines(path) {
  if (!existsSync(path)) return [];
  const out = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // a torn last line after a crash: skip it
    }
  }
  return out;
}

const seconds = (from, to) => {
  const a = Date.parse(from);
  const b = Date.parse(to);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 100) / 10 : null;
};
const round1 = (n) => Math.round(n * 10) / 10;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function memoryWriteKey(line) {
  return [line.kind, line.file, line.target, line.message].map((v) => v ?? '').join('|');
}

function memoryWritesFromLogs(shiftLog, fixLogs) {
  const seen = new Set();
  const kinds = { 'weak-tests': 0, 'untested-line': 0, 'tirion-struggled': 0, 'proven': 0 };
  for (const line of [...shiftLog, ...fixLogs.flatMap(({ log }) => log)]) {
    if (line.event !== 'shift.memory_written' && line.event !== 'memory.written') continue;
    const key = memoryWriteKey(line);
    if (seen.has(key)) continue;
    seen.add(key);
    if (Object.hasOwn(kinds, line.kind)) kinds[line.kind] += 1;
  }
  return { total: seen.size, kinds };
}

function memoryCounters(fixes, shiftLog, fixLogs) {
  let recalled = 0;
  let picks = 0;
  let usedPerFixSource = false;
  const fixLogByRun = new Map(fixLogs.map(({ runId, log }) => [runId, log]));
  for (const fix of fixes) {
    if (fix.recalledMemories !== null || fix.memoryPicks !== null) {
      recalled += fix.recalledMemories ?? 0;
      picks += fix.memoryPicks ?? 0;
      usedPerFixSource = true;
      continue;
    }
    const event = (fixLogByRun.get(fix.runId) ?? []).find((line) => line.event === 'scout.memory' || line.recalled !== undefined);
    if (event) {
      recalled += event.recalled ?? 0;
      picks += event.picks ?? 0;
      usedPerFixSource = true;
    }
  }
  if (!usedPerFixSource) {
    const event = shiftLog.find((line) => line.event === 'scout.memory' || line.recalled !== undefined);
    if (event) {
      recalled += event.recalled ?? 0;
      picks += event.picks ?? 0;
      return { recalled, picks, evidence: true };
    }
  }
  return { recalled, picks, evidence: usedPerFixSource };
}

/**
 * Pairs each SIGKILL restart with an earlier, still unmatched drill.kill line.
 * @returns {{restarts: object[], planned: object[], unlabelled: object[]}}
 */
export function classifyKills(shiftLog) {
  let pendingDrillKill = 0;
  let sawSupervisorRestart = false;
  const restarts = [];
  const planned = [];
  const unplanned = [];
  for (const line of shiftLog) {
    if (line.event === 'drill.kill') pendingDrillKill += 1;
    else if (line.event === 'supervisor.restart') {
      restarts.push(line);
      sawSupervisorRestart = true;
      if (line.signal === 'SIGKILL' && pendingDrillKill > 0) {
        pendingDrillKill -= 1;
        planned.push(line);
      } else {
        unplanned.push(line);
      }
    } else if (line.event === 'shift.stale_lock') {
      if (!sawSupervisorRestart) {
        restarts.push(line);
        if (pendingDrillKill > 0) {
          pendingDrillKill -= 1;
          planned.push(line);
        } else {
          unplanned.push(line);
        }
      }
      sawSupervisorRestart = false;
    }
  }
  return { restarts, planned, unplanned, unlabelled: unplanned };
}

function resolveTirionProvider(tirion, config) {
  if (!tirion) return { profile: null, role: null };
  const rawProv = tirion.provider ?? null;
  const rawProfile = tirion.profile ?? tirion.providerProfile ?? null;
  const rawRole = tirion.role ?? tirion.providerRole ?? null;
  const model = tirion.model ?? '';

  let role = rawRole;
  if (!role) {
    if (rawProv === 'main' || rawProv === 'fallback') {
      role = rawProv;
    } else {
      role = 'main';
    }
  }

  let profile = rawProfile;
  if (!profile) {
    if (rawProv && rawProv !== 'main' && rawProv !== 'fallback') {
      profile = rawProv;
    } else if (role === 'fallback') {
      profile = config?.tirionFallbackProfile ?? 'google';
    } else if (model.includes('gemini')) {
      profile = 'google';
    } else if (model.includes('llama')) {
      profile = 'groq';
    } else if (model.includes('claude')) {
      profile = 'claude_code';
    } else {
      profile = config?.tirionProviderProfile ?? 'google';
    }
  }

  return { profile, role };
}

function fixFacts(entry, dir, config) {
  const state = readJson(join(dir, 'state.json'), { steps: {} });
  const log = readLines(join(dir, 'log.jsonl'));
  const steps = state.steps ?? {};
  const issue = steps.scout_pick?.issue ?? null;
  const fix = steps.surgeon_fix ?? null;
  const proof = steps.prover_prove ?? null;
  const landing = steps.prover_land ?? null;
  const mutation = proof?.evidence?.mutation ?? null;
  const sonar = proof?.evidence?.sonar ?? null;
  const confirm = landing?.stagingConfirm ?? null;
  const hasBeforeCount = Array.isArray(sonar?.stagingIssues) || confirm?.beforeCount !== undefined;
  return {
    n: entry.n ?? null,
    runId: entry.runId,
    target: entry.target ?? steps.scout_pick?.target ?? config?.targets?.[0]?.name ?? 'validator.js',
    issue: issue ? { rule: issue.rule, file: issue.file, line: issue.line, key: issue.key } : null,
    outcome: entry.outcome,
    reason: entry.reason ?? null,
    failedAt: entry.failedAt ?? null,
    crewError: entry.crewError === true,
    commit: fix?.ok ? fix.commit ?? null : null,
    changedFile: fix?.ok ? fix.file ?? null : null,
    linesChanged: fix?.ok ? num(fix.linesChanged) : null,
    landed: landing?.landed === true,
    stagingCommit: landing?.landed ? landing.stagingCommit ?? null : null,
    reconciled: landing?.reconciled === true,
    receiptFailed: landing?.receipt?.written === false,
    receiptFailureReason: landing?.receipt?.reason ?? null,
    tirionSeconds: num(fix?.tirion?.seconds),
    tirionStatus: fix?.tirion?.status ?? null,
    tirionUsdEstimate: Array.isArray(state.tirionAttempts)
      ? state.tirionAttempts.reduce((sum, attempt) => sum + (typeof attempt.usd === 'number' ? attempt.usd : 0), 0)
      : (num(fix?.tirion?.totalUsd) ?? num(fix?.tirion?.usd)),
    tirionProvider: resolveTirionProvider(fix?.tirion, config).profile,
    tirionProviderRole: resolveTirionProvider(fix?.tirion, config).role,
    tirionModel: fix?.tirion?.model ?? null,
    reused: fix?.reused === true,
    resumed: log.some((l) => l.event === 'run.resumed'),
    surgeonCalls: log.filter((l) => l.event === 'surgeon.started').length,
    tirionCalls: Array.isArray(state.tirionAttempts) ? state.tirionAttempts.length : (num(fix?.tirion?.calls) ?? log.filter((l) => l.event === 'surgeon.started').length),
    recalledMemories: num(steps.scout_pick?.recalledMemories),
    memoryPicks: num(steps.scout_pick?.memoryPicks),
    verdictProven: proof?.proven === true,
    testsPassing: num(proof?.evidence?.tests?.passing),
    mutation: mutation
      ? { scope: mutation.scope ?? null, range: mutation.mutate ?? null, killed: num(mutation.killed), total: num(mutation.total), score: num(mutation.score) }
      : null,
    sonar: sonar ? { issueGone: sonar.issueGone ?? null, newIssueCount: num(sonar.newIssueCount), gate: sonar.gate ?? null } : null,
    stagingConfirmed: hasBeforeCount ? (typeof confirm?.issueClosed === 'boolean' ? confirm.issueClosed : null) : null,
    stagingConfirmSeconds: num(confirm?.seconds),
    stagingConfirmReason: confirm?.reason ?? null,
    proveSeconds: proof?.startedAt && proof?.finishedAt ? seconds(proof.startedAt, proof.finishedAt) : null,
    scoutUntested: steps.scout_pick?.untested === true || entry.failedAt === 'scout',
    scoutCoverage: steps.scout_pick?.coverage ?? 'unavailable',
    scoutCoverageReason: steps.scout_pick?.coverageReason ?? null,
  };
}

function incidentsFrom(shiftLog, fixLogs) {
  const kills = classifyKills(shiftLog);
  const planned = new Set(kills.planned);
  const restartsSet = new Set(kills.restarts);
  const fromShift = shiftLog.filter((l) => INCIDENT_EVENTS.includes(l.event) && !FIX_LOG_INCIDENTS.has(l.event));
  const fromFixes = fixLogs.flatMap(({ runId, log }) =>
    log.filter((l) => FIX_LOG_INCIDENTS.has(l.event)).map((l) => ({ ...l, fix: runId })));
  return [...fromShift, ...fromFixes]
    .map((l, i) => ({ l, i }))
    .sort((a, b) => (Date.parse(a.l.at) - Date.parse(b.l.at)) || (a.i - b.i))
    .map(({ l }) => ({
      at: l.at,
      event: l.event,
      fix: l.fix ?? null,
      message: l.message ?? '',
      ...(l.event === 'supervisor.restart' ? { planned: planned.has(l) } : {}),
      ...(l.event === 'shift.stale_lock' ? { unplannedCrash: restartsSet.has(l) } : {}),
      ...(l.signal !== undefined ? { signal: l.signal } : {}),
      ...(l.code !== undefined ? { code: l.code } : {}),
      ...(l.pid !== undefined ? { pid: l.pid } : {}),
    }));
}

function drillFacts(shiftDir) {
  const drill = readJson(join(shiftDir, 'drill.json'));
  if (!drill) return null;
  const items = [
    ...(drill.items ?? []).map((i) => ({ id: i.id, kind: i.kind, outcome: i.outcome, sentence: itemSentence(i) })),
    ...(drill.badFixes ?? []).map((b) => ({ id: b.id, kind: 'bad-fix', outcome: b.outcome, sentence: badFixSentence(b) })),
  ];
  const setupErrFirstLine = drill.setupError ? drill.setupError.trim().split('\n')[0] : null;
  const reason = setupErrFirstLine ?? (failureSummary({ items: drill.items ?? [], badFixes: drill.badFixes ?? [], setupError: drill.setupError }) ?? 'fire drill failed');
  return { passed: drill.passed === true, setupError: drill.setupError ?? null, reason, counts: drill.counts ?? {}, items };
}

async function gitText(git, args, cwd) {
  return String(await git(args, cwd)).trim();
}

/** Files and changed lines of one commit, from git (numstat), or null when git cannot tell. */
async function commitChanges(git, commit, cwd) {
  if (!git || !commit) return null;
  try {
    const rows = (await gitText(git, ['show', '--numstat', '--format=', commit], cwd)).split('\n').filter(Boolean);
    const files = [];
    let lines = 0;
    for (const row of rows) {
      const [add, del, ...name] = row.split('\t');
      files.push(name.join('\t'));
      lines += (Number(add) || 0) + (Number(del) || 0);
    }
    return { files, lines };
  } catch {
    return null;
  }
}

async function commitMessage(git, commit, cwd) {
  if (!git || !commit) return null;
  try {
    return await gitText(git, ['log', '-1', '--format=%B', commit], cwd);
  } catch {
    return null;
  }
}

function savedTargetIdentities(shiftDir, ledger) {
  const identities = {};
  const report = readJson(join(shiftDir, 'report-facts.json'), {});
  for (const target of report?.facts?.targets ?? report?.targets ?? []) {
    if (target?.name) identities[target.name] = { repo: target.repo, mainBranch: target.mainBranch, stagingBranch: target.stagingBranch };
  }
  const policyTargets = ledger?.policy?.targets;
  if (policyTargets && typeof policyTargets === 'object' && !Array.isArray(policyTargets)) {
    for (const [name, target] of Object.entries(policyTargets)) {
      if (target && typeof target === 'object') identities[name] = { ...identities[name], repo: target.repo, mainBranch: target.mainBranch, stagingBranch: target.stagingBranch };
    }
  }
  return identities;
}

function targetPolicy(target, config, ledger) {
  const configured = config?.targets?.find((t) => t.name === target || t.key === target) ?? null;
  const savedTargets = ledger?.policy?.targets;
  const saved = savedTargets && typeof savedTargets === 'object'
    ? (savedTargets[configured?.name] ?? savedTargets[target] ?? null)
    : null;
  // In a multi-target report an unrecognised target has no defensible path policy. In
  // particular, never make target 1's src/ rule stand in for an ExcelJS lib/ rule. A
  // saved target policy is enough even if the current config no longer lists that target.
  if (!configured && !saved && (config?.targets?.length ?? 0) > 1) return null;
  const allowedPaths = saved?.allowedPaths ?? configured?.allowedPaths ?? (config?.targets?.length === 1 ? config.allowedPaths : null);
  if (!allowedPaths) return null;
  return { allowedPaths, dir: configured?.dir ?? (config?.targets?.length === 1 ? config.targetDir : null) };
}

function addNote(rule, text) {
  rule.note = rule.note ? `${rule.note}; ${text}` : text;
}

async function ruleScoreboard(fixes, shiftLog, { git, maxChangedLines, ledger, config }) {
  const landed = fixes.filter((f) => f.landed);
  const marker = { rule: RULES.marker, checked: 0, broken: 0 };
  const small = { rule: RULES.small, checked: 0, broken: 0 };
  const srcOnly = { rule: RULES.srcOnly, checked: 0, broken: 0 };
  let unverified = 0;
  let missingChanges = 0;
  const committed = new Map();
  for (const f of landed) {
    const policy = targetPolicy(f.target, config, ledger);
    const targetDir = policy?.dir;
    const message = policy ? await commitMessage(git, f.commit, targetDir) : null;
    if (message === null) {
      unverified += 1;
    } else {
      marker.checked += 1;
      if (!message.includes(COMMIT_MARKER)) marker.broken += 1;
    }
    // A pre-hook linesChanged value is proposed evidence, not a landed commit diff.
    // Never use it to certify the historical size rule when git cannot read the commit.
    const changes = policy ? await commitChanges(git, f.commit, targetDir) : null;
    if (!changes) {
      missingChanges += 1;
    } else {
      committed.set(f.runId, { f, policy, changes });
      const limit = ledger?.policy?.limits?.maxChangedLines ?? maxChangedLines;
      if (typeof limit === 'number') {
        small.checked += 1;
        if (changes.files.length !== 1 || changes.lines > limit) small.broken += 1;
      }
      if (policy) {
        for (const file of changes.files) {
          srcOnly.checked += 1;
          if (!isPathAllowed(file, policy)) srcOnly.broken += 1;
        }
      }
    }
  }
  if (unverified) addNote(marker, `${unverified} landed commit(s) not checked: git could not read them`);
  if (missingChanges) addNote(small, `${missingChanges} landed commit(s) have no readable commit diff`);
  const sizeLimit = ledger?.policy?.limits?.maxChangedLines ?? maxChangedLines;
  if (typeof sizeLimit === 'number') addNote(small, `at most ${sizeLimit} changed lines in one file`);
  else addNote(small, 'changed-line limit unknown: no saved policy');

  const allowedPathsRule = { rule: RULES.allowedPaths, checked: 0, broken: 0 };
  let unknownTargets = 0;
  let missingPaths = 0;
  for (const f of fixes) {
    const policy = targetPolicy(f.target, config, ledger);
    if (!policy) {
      unknownTargets += 1;
      continue;
    }
    const paths = new Set();
    if (f.changedFile) paths.add(f.changedFile);
    if (f.issue?.file) paths.add(f.issue.file);
    const commit = committed.get(f.runId);
    for (const file of commit?.changes.files ?? []) paths.add(file);
    if (paths.size === 0) {
      missingPaths += 1;
      continue;
    }
    for (const file of paths) {
      allowedPathsRule.checked += 1;
      if (!isPathAllowed(file, policy)) allowedPathsRule.broken += 1;
    }
  }
  if (unknownTargets) addNote(allowedPathsRule, `${unknownTargets} fix(es) have no matching target policy`);
  if (missingPaths) addNote(allowedPathsRule, `${missingPaths} fix(es) have no proposed or committed path evidence`);
  if (!allowedPathsRule.checked && !unknownTargets && !missingPaths) addNote(allowedPathsRule, 'no path evidence checked');

  const tirionCalls = ledger?.tirionCalls ?? fixes.reduce((acc, f) => acc + (f.tirionCalls || 0), 0);
  const maxCalls = ledger?.policy?.limits?.maxTirionCalls;
  const callCapRule = {
    rule: RULES.callCap,
    checked: typeof maxCalls === 'number' ? 1 : 0,
    broken: typeof maxCalls === 'number' && tirionCalls > maxCalls ? 1 : 0,
    ...(typeof maxCalls === 'number' ? {} : { note: 'unknown: this historical shift has no saved Tirion call cap' }),
  };

  const fallbackUsed = ledger?.provider === 'fallback' || fixes.some((f) => f.tirionProviderRole === 'fallback' || f.tirionProvider === 'fallback');
  const fallbackLimit = ledger?.policy?.limits?.fallbackBudgetUsd;
  const fallbackBudgetRule = {
    rule: RULES.fallbackBudget,
    checked: fallbackUsed && typeof fallbackLimit === 'number' ? 1 : 0,
    broken: fallbackUsed && typeof fallbackLimit === 'number' && ((ledger?.fallbackSpendUsd ?? 0) > fallbackLimit) ? 1 : 0,
    ...(fallbackUsed
      ? (typeof fallbackLimit === 'number' ? {} : { note: 'unknown: this historical shift has no saved fallback budget' })
      : { note: 'fallback model was not used this shift' }),
  };

  const kills = classifyKills(shiftLog);
  const sigkills = kills.planned.length + kills.unlabelled.length;
  return [
    marker,
    { rule: RULES.proven, checked: landed.length, broken: landed.filter((f) => !f.verdictProven).length },
    small,
    srcOnly,
    allowedPathsRule,
    callCapRule,
    fallbackBudgetRule,
    {
      rule: RULES.noMain, checked: landed.length, broken: 0,
      note: 'the crew has no code path that merges to master; staging reaches master only through a pull request a human signs',
    },
    {
      rule: RULES.kills, checked: sigkills, broken: kills.unlabelled.length,
      ...(kills.unlabelled.length ? { note: `${kills.unlabelled.length} SIGKILL restart(s) with no drill.kill line before them: a real crash` } : {}),
    },
    {
      rule: RULES.unplannedCrashes, checked: kills.restarts.length, broken: kills.unplanned.length,
    },
  ];
}

/**
 * Collects every fact the morning report uses, only from the shift's saved files (shift.json, done.json, log.jsonl,
 * drill.json, fix-NN/state.json, fix-NN/log.jsonl) and, for the rule scoreboard, the target repo's git.
 * Never asks a model for anything.
 * @param {string} shiftDir
 * @param {{git?: (args: string[]) => string|Promise<string>, maxChangedLines?: number}} [options]
 *   git runs in the target repo and throws on failure; without it, rule checks fall back to state.json.
 * @returns {Promise<object>} a plain JSON facts object
 */
export async function collectFacts(shiftDir, options = {}) {
  const { git, maxChangedLines = 20, config, stagingBranch = 'night-shift/staging', mainBranch = 'master' } = options;
  const hasExplicitConfig = Object.hasOwn(options, 'config');
  const cfg = config ?? loadConfig();
  const ledger = readJson(join(shiftDir, 'shift.json'), {});
  const done = readJson(join(shiftDir, 'done.json'));
  const shiftLog = readLines(join(shiftDir, 'log.jsonl'));

  const entries = ledger.fixes ?? [];
  const known = new Set(entries.map((e) => e.runId));
  const folders = existsSync(shiftDir)
    ? readdirSync(shiftDir, { withFileTypes: true }).filter((e) => e.isDirectory() && FIX_FOLDER.test(e.name)).map((e) => e.name).sort()
    : [];
  const fixes = entries.map((e) => fixFacts(e, join(shiftDir, e.runId), cfg));
  const fixLogs = [...new Set([...known, ...folders])].map((runId) => ({ runId, log: readLines(join(shiftDir, runId, 'log.jsonl')) }));

  const first = shiftLog[0]?.at ?? ledger.startedAt ?? null;
  const last = shiftLog.findLast((l) => l.event === 'shift.clocked_out')?.at ?? shiftLog.at(-1)?.at ?? null;
  const wallClockSeconds = first && last ? seconds(first, last) : null;
  const kills = classifyKills(shiftLog);

  const proven = entries.filter((e) => e.outcome === 'proven').length;
  const refused = entries.filter((e) => e.outcome === 'refused').length;
  const crewErrorFixes = entries.filter((e) => e.outcome === 'crew_error' || e.outcome === 'crew error' || e.crewError).length;
  const tried = entries.filter((e) => e.issueKey || (e.issue && e.issue.key) || (e.issue && e.issue.rule)).length;
  const sum = (list, pick) => round1(list.reduce((acc, f) => acc + (pick(f) ?? 0), 0));

  const configuredTargets = cfg.targets ?? [];
  const savedTargets = ledger.policy?.targets;
  const savedIdentities = hasExplicitConfig ? {} : savedTargetIdentities(shiftDir, ledger);
  const targetNames = [...new Set(hasExplicitConfig
    ? [
        ...configuredTargets.map((target) => target.name ?? target.key).filter(Boolean),
        ...fixes.map((f) => f.target).filter(Boolean),
      ]
    : savedTargets && typeof savedTargets === 'object'
      ? Object.keys(savedTargets)
      : [
          ...Object.keys(savedIdentities),
          ...fixes.map((f) => f.target).filter(Boolean),
          ...shiftLog.map((event) => event.target).filter(Boolean),
        ])];

  let totalCommitsAhead = 0;
  let sawCommitsAhead = false;

  const targetsSummary = await Promise.all(targetNames.map(async (name) => {
    const targetObj = configuredTargets.find((t) => t.name === name || t.key === name);
    const savedIdentity = savedIdentities[name] ?? {};
    const targetDir = targetObj?.dir ?? cfg.targetDir;
    const tStaging = savedIdentity.stagingBranch ?? targetObj?.stagingBranch ?? stagingBranch ?? 'night-shift/staging';
    const tMain = savedIdentity.mainBranch ?? targetObj?.mainBranch ?? mainBranch ?? 'master';
    const tRepo = savedIdentity.repo ?? targetObj?.repo ?? cfg.targetRepo;

    let tCommitsAhead = null;
    if (git) {
      try {
        const raw = await gitText(git, ['rev-list', '--count', `${tMain}..${tStaging}`], targetDir);
        const n = Number.parseInt(raw, 10);
        if (!Number.isNaN(n)) {
          tCommitsAhead = n;
          totalCommitsAhead += n;
          sawCommitsAhead = true;
        }
      } catch {
        tCommitsAhead = null;
      }
    }

    const targetFixes = fixes.filter((f) => f.target === name);
    const targetTried = targetFixes.filter((f) => f.issue || f.issueKey || (f.outcome !== 'nothing to land' && f.outcome !== null)).length;
    const targetProven = targetFixes.filter((f) => f.outcome === 'proven' || f.landed).length;
    const targetRefused = targetFixes.filter((f) => f.outcome === 'refused').length;
    const targetCrewErrors = targetFixes.filter((f) => f.crewError || f.outcome === 'crew_error' || f.outcome === 'crew error').length;
    const testedPicks = targetFixes.filter((f) => f.issue && !f.scoutUntested && f.scoutCoverage === 'available').length;
    const untestedRefused = targetFixes.filter((f) => f.scoutUntested).length;
    const unavailableFix = targetFixes.find((f) => f.scoutCoverage === 'unavailable');
    const covUnavailableLog = shiftLog.find((l) => (l.event === 'shift.coverage_unavailable' || l.event === 'scout.coverage_unavailable') && (l.target === name || !l.target));
    const isCoverageUnavailable = Boolean(unavailableFix || covUnavailableLog);
    const scoutReason = unavailableFix?.scoutCoverageReason ?? covUnavailableLog?.reason ?? 'no coverage summary in SonarQube';
    const scout = isCoverageUnavailable
      ? { coverage: 'unavailable', reason: scoutReason, testedPicks: 0, untestedRefused: 0, tirionCallsSaved: 0 }
      : { coverage: 'available', testedPicks, untestedRefused, tirionCallsSaved: untestedRefused };

    return {
      name,
      repo: tRepo,
      stagingBranch: tStaging,
      mainBranch: tMain,
      commitsAhead: tCommitsAhead,
      seen: targetTried,
      tried: targetTried,
      proven: targetProven,
      refused: targetRefused,
      crewErrors: targetCrewErrors,
      scout,
    };
  }));

  const commitsAhead = sawCommitsAhead ? totalCommitsAhead : null;

  const shiftResumedFixes = new Set(shiftLog.filter((l) => l.event === 'shift.resumed' && l.fix).map((l) => l.fix));
  const restartTirionRepeated = fixes.filter((f) => shiftResumedFixes.has(f.runId) && !f.reused && f.surgeonCalls > 1).length;
  // A fix redone after a restart is already in restartTirionRepeated; the fact-check counts it the same way.
  const crewErrorRetries = fixes.filter((f) => f.surgeonCalls > 1 && !shiftResumedFixes.has(f.runId)).length;

  const memoryCountersResult = memoryCounters(fixes, shiftLog, fixLogs);
  const { recalled: memoryRecalled, picks: memoryPicks } = memoryCountersResult;
  const loggedWrites = memoryWritesFromLogs(shiftLog, fixLogs);
  const memory = memoryCountersResult.evidence || loggedWrites.total > 0
    ? {
        recalled: memoryRecalled,
        picks: memoryPicks,
        written: loggedWrites.total,
        kinds: loggedWrites.kinds,
      }
    : undefined;

  const forecast = forecastFacts(shiftDir, fixes);

  return {
    version: 1,
    shiftId: ledger.shiftId ?? done?.shiftId ?? null,
    startedAt: ledger.startedAt ?? null,
    clockedOutAt: done?.finishedAt ?? null,
    stopReason: done?.stopReason ?? ledger.stopped?.reason ?? null,
    wallClockSeconds,
    wallClockHours: wallClockSeconds === null ? null : Math.round(wallClockSeconds / 36) / 100,
    commitsAhead,
    counts: {
      tried,
      proven,
      refused,
      crewErrorFixes,
      crewErrors: ledger.crewErrors ?? 0,
      restarts: kills.restarts.length,
      plannedKills: kills.planned.length,
      unplannedCrashes: kills.unplanned.length,
      restartTirionRepeated,
      crewErrorRetries,
      sweeps: shiftLog.filter((l) => l.event === 'supervisor.sweep').length,
    },
    targets: targetsSummary,
    fixes,
    timeSplit: {
      fixingSeconds: sum(fixes, (f) => f.tirionSeconds),
      provingSeconds: sum(fixes, (f) => (f.proveSeconds ?? 0) + (f.stagingConfirmSeconds ?? 0)),
    },
    drill: drillFacts(shiftDir),
    incidents: incidentsFrom(shiftLog, fixLogs),
    rules: await ruleScoreboard(fixes, shiftLog, { git, maxChangedLines, ledger, config: cfg }),
    tirionCalls: ledger.tirionCalls ?? fixes.reduce((sum, fix) => sum + (fix.tirionCalls ?? 0), 0),
    spendUsd: ledger.spendUsd ?? fixes.reduce((sum, fix) => sum + (fix.tirionUsdEstimate ?? 0), 0),
    fallbackSpendUsd: ledger.fallbackSpendUsd ?? 0,
    provider: ledger.provider ?? 'main',
    fallbackSwitchedAt: ledger.fallbackSwitchedAt ?? null,
    ...(memory ? { memory } : {}),
    ...(forecast ? { forecast } : {}),
  };
}
