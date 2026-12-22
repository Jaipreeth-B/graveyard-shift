// The fact-check re-derives the report's key numbers from the raw saved files with its own small readers.
// It deliberately does NOT use collectFacts (src/report/facts.js): two separate code paths must agree.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewCommunicationTrace } from '@future-agi/omega-core';
import { loadConfig } from '../config.js';
import { readForecastFile } from './forecast-file.js';
import { DRILL_HEADING, FACTS_BLOCK_END, FACTS_BLOCK_START, RECEIPTS_HEADING, SUMMARY_HEADING } from './render.js';

const FIX_DIR = /^fix-\d+$/;

function rawJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function forecastNumbers(shiftDir, states, shiftJson) {
  const forecast = readForecastFile(shiftDir);
  if (!forecast) return null;
  const issueMap = new Map();
  const targets = [];
  for (const { name, issues } of forecast.targets) {
    const row = { name, provable: 0, weak: 0, impossible: 0, tried: 0, proven: 0 };
    for (const [key, issue] of Object.entries(issues)) {
      issueMap.set(key, { ...issue, target: name });
      row[issue.verdict] += 1;
    }
    targets.push(row);
  }
  const accuracy = { provable: { tried: 0, proven: 0, refused: 0, notFinished: 0 }, weak: { tried: 0, proven: 0, refused: 0, notFinished: 0 }, unknown: { tried: 0, proven: 0, refused: 0, notFinished: 0 } };
  const provableRefused = [];
  const ledger = new Map((Array.isArray(shiftJson.fixes) ? shiftJson.fixes : []).filter((f) => f?.runId).map((f) => [f.runId, f]));
  for (const state of states) {
    const issue = state.steps?.scout_pick?.issue;
    if (!issue?.key) continue;
    const entry = ledger.get(state.runId) ?? ledger.get(state._folderName) ?? {};
    const forecastIssue = issueMap.get(issue.key);
    const kind = forecastIssue?.verdict ?? 'unknown';
    const a = accuracy[kind];
    a.tried += 1;
    const proven = entry.outcome === 'proven' || state.steps?.prover_land?.outcome === 'proven' || state.steps?.prover_land?.landed === true;
    if (proven) a.proven += 1;
    else if (entry.outcome === 'refused' || state.steps?.prover_land?.outcome === 'refused') a.refused += 1;
    else a.notFinished += 1;
    const target = targets.find((row) => row.name === (state.target ?? state.steps?.scout_pick?.target ?? forecastIssue?.target));
    if (target) {
      target.tried += 1;
      if (proven) target.proven += 1;
    }
    if (forecastIssue?.verdict === 'provable' && (entry.outcome === 'refused' || state.steps?.prover_land?.outcome === 'refused')) provableRefused.push({ target: state.target ?? forecastIssue.target, file: issue.file, line: issue.line, reason: entry.reason ?? state.steps?.prover_land?.reason ?? 'no reason saved' });
  }
  return {
    measuredAt: forecast.measuredAt,
    minMutationScore: forecast.minMutationScore,
    openIssues: issueMap.size,
    counts: Object.fromEntries(['provable', 'weak', 'impossible'].map((kind) => [kind, targets.reduce((sum, row) => sum + row[kind], 0)])),
    targets,
    accuracy,
    provableRefused,
  };
}

/** Every fix-NN/state.json in the shift folder, in folder order. */
function readFixStates(shiftDir) {
  if (!existsSync(shiftDir)) return [];
  return readdirSync(shiftDir)
    .filter((name) => FIX_DIR.test(name))
    .sort()
    .map((name) => {
      const state = rawJson(join(shiftDir, name, 'state.json'));
      if (state && typeof state === 'object') {
        state._folderName = name;
      }
      return state;
    })
    .filter(Boolean);
}

/** The shift log's events, in order (torn lines skipped). */
function readShiftEvents(shiftDir) {
  const path = join(shiftDir, 'log.jsonl');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
}

/** Saved target identity is historical metadata, never a source for report counts. */
function savedTargetIdentities(shiftDir, shiftJson) {
  const identities = {};
  const report = rawJson(join(shiftDir, 'report-facts.json'));
  for (const target of report?.facts?.targets ?? report?.targets ?? []) {
    if (target?.name) identities[target.name] = { repo: target.repo, mainBranch: target.mainBranch, stagingBranch: target.stagingBranch };
  }
  const policyTargets = shiftJson?.policy?.targets;
  if (policyTargets && typeof policyTargets === 'object' && !Array.isArray(policyTargets)) {
    for (const [name, target] of Object.entries(policyTargets)) {
      if (target && typeof target === 'object') identities[name] = { ...identities[name], repo: target.repo, mainBranch: target.mainBranch, stagingBranch: target.stagingBranch };
    }
  }
  return identities;
}

/** The numbers the fact-check knows from saved state alone. */
export function savedNumbers(shiftDir, options = {}) {
  const { git, stagingBranch = 'night-shift/staging', mainBranch = 'master', config } = options;
  const hasExplicitConfig = Object.hasOwn(options, 'config');
  const configured = config ?? loadConfig();
  const shiftJson = rawJson(join(shiftDir, 'shift.json')) ?? {};
  const ledgerFixes = Array.isArray(shiftJson.fixes) ? shiftJson.fixes : [];
  const savedIdentities = hasExplicitConfig ? {} : savedTargetIdentities(shiftDir, shiftJson);
  const ledgerByRunId = new Map();
  for (const fix of ledgerFixes) {
    if (fix && typeof fix === 'object' && fix.runId) {
      ledgerByRunId.set(fix.runId, fix);
    }
  }

  const states = readFixStates(shiftDir);
  const forecast = forecastNumbers(shiftDir, states, shiftJson);
  const usageFromStates = states.reduce((total, state) => {
    const fix = state.steps?.surgeon_fix ?? {};
    const attempts = Array.isArray(state.tirionAttempts) ? state.tirionAttempts : (Array.isArray(fix.tirionAttempts) ? fix.tirionAttempts : (Array.isArray(fix.tirion?.attempts) ? fix.tirion.attempts : null));
    if (attempts) {
      total.calls += attempts.length;
      total.usd += attempts.reduce((sum, attempt) => sum + (typeof attempt.usd === 'number' ? attempt.usd : 0), 0);
    } else if (fix.tirion) {
      total.calls += 1;
      total.usd += typeof fix.tirion.usd === 'number' ? fix.tirion.usd : 0;
    }
    return total;
  }, { calls: 0, usd: 0 });
  const tried = states.filter((s) => s.steps?.scout_pick?.issue);
  const proven = tried.filter((s) => {
    const entry = ledgerByRunId.get(s.runId) ?? ledgerByRunId.get(s._folderName);
    return entry ? entry.outcome === 'proven' : s.steps?.prover_land?.outcome === 'proven';
  });
  const crewErrorFixes = tried.filter((s) => {
    const entry = ledgerByRunId.get(s.runId) ?? ledgerByRunId.get(s._folderName);
    return (
      (entry && (entry.crewError === true || entry.outcome === 'crew_error' || entry.outcome === 'crew error')) ||
      Boolean(s.steps?.surgeon_fix?.infra) ||
      s.steps?.prover_land?.outcome === 'crew_error' ||
      s.steps?.prover_land?.outcome === 'crew error'
    );
  });
  const refused = tried.filter((s) => !proven.includes(s) && !crewErrorFixes.includes(s));
  const events = readShiftEvents(shiftDir);
  const policyTargets = shiftJson.policy?.targets;
  const savedTargetNames = policyTargets && typeof policyTargets === 'object'
    ? (Array.isArray(policyTargets) ? policyTargets : Object.keys(policyTargets))
    : [];
  const representedTargetNames = savedTargetNames.length > 0
    ? savedTargetNames
    : [
        ...ledgerFixes.map((fix) => fix?.target),
        ...states.map((state) => state.target ?? state.steps?.scout_pick?.target),
        ...events.map((event) => event.target ?? event.targetName),
        ...Object.keys(savedIdentities),
      ].filter((name) => typeof name === 'string' && name.length > 0);
  const targetNames = new Set(representedTargetNames);
  if (targetNames.size === 0 && states.length > 0 && configured.targets?.[0]?.name) {
    targetNames.add(configured.targets[0].name);
  }
  const cfg = !hasExplicitConfig && targetNames.size > 0
    ? { ...configured, targets: (configured.targets ?? []).filter((target) => targetNames.has(target.name) || targetNames.has(target.key)) }
    : configured;

  let killsWaiting = 0;
  let sawSupervisorRestart = false;
  let restarts = 0;
  let plannedKills = 0;
  let unplannedCrashes = 0;
  for (const e of events) {
    if (e.event === 'drill.kill') {
      killsWaiting += 1;
    } else if (e.event === 'supervisor.restart') {
      restarts += 1;
      sawSupervisorRestart = true;
      if (e.signal === 'SIGKILL' && killsWaiting > 0) {
        killsWaiting -= 1;
        plannedKills += 1;
      } else {
        unplannedCrashes += 1;
      }
    } else if (e.event === 'shift.stale_lock') {
      if (!sawSupervisorRestart) {
        restarts += 1;
        if (killsWaiting > 0) {
          killsWaiting -= 1;
          plannedKills += 1;
        } else {
          unplannedCrashes += 1;
        }
      }
      sawSupervisorRestart = false;
    }
  }

  let commitsAhead = null;
  if (git) {
    let totalCommits = 0;
    let sawCommits = false;
    for (const t of (cfg.targets ?? [])) {
      const saved = savedIdentities[t.name] ?? savedIdentities[t.key] ?? {};
      try {
        const raw = String(git(['rev-list', '--count', `${saved.mainBranch ?? t.mainBranch ?? mainBranch}..${saved.stagingBranch ?? t.stagingBranch ?? stagingBranch}`], t.dir)).trim();
        const n = Number.parseInt(raw, 10);
        if (!Number.isNaN(n)) {
          totalCommits += n;
          sawCommits = true;
        }
      } catch {
        // skip
      }
    }
    if (sawCommits) commitsAhead = totalCommits;
  }

  const shiftResumedFixes = new Set(events.filter((e) => e.event === 'shift.resumed' && e.fix).map((e) => e.fix));
  const crewErrorRetries = states.filter((s) => {
    if (shiftResumedFixes.has(s._folderName ?? s.runId)) return false;
    const logPath = join(shiftDir, s._folderName ?? s.runId, 'log.jsonl');
    if (!existsSync(logPath)) return false;
    const lines = readFileSync(logPath, 'utf8').split('\n').filter(Boolean);
    const surgeonStartedCount = lines.filter((l) => l.includes('"event":"surgeon.started"')).length;
    return surgeonStartedCount > 1;
  }).length;

  const drill = rawJson(join(shiftDir, 'drill.json'));
  const defaultTargetName = cfg.targets?.[0]?.name ?? 'validator.js';
  const targets = (cfg.targets ?? []).map((t) => {
    const saved = savedIdentities[t.name] ?? savedIdentities[t.key] ?? {};
    return {
      name: t.name,
      repo: saved.repo ?? t.repo ?? cfg.targetRepo ?? null,
      stagingBranch: saved.stagingBranch ?? t.stagingBranch ?? stagingBranch,
      mainBranch: saved.mainBranch ?? t.mainBranch ?? mainBranch,
    };
  });
  const targetsScout = (cfg.targets ?? []).map((t) => {
    const targetStates = states.filter((s) => (s.target ?? s.steps?.scout_pick?.target ?? defaultTargetName) === t.name);
    const testedPicks = targetStates.filter((s) => s.steps?.scout_pick?.issue && !s.steps?.scout_pick?.untested && s.steps?.scout_pick?.coverage === 'available').length;
    const untestedRefused = targetStates.filter((s) => s.steps?.scout_pick?.untested === true || s.steps?.prover_land?.failedAt === 'scout').length;
    const unavailableFix = targetStates.find((s) => s.steps?.scout_pick?.issue && s.steps?.scout_pick?.coverage !== 'available');
    const covUnavailableLog = events.find((l) => (l.event === 'shift.coverage_unavailable' || l.event === 'scout.coverage_unavailable') && (l.target === t.name || (!l.target && targetStates.length > 0)));
    const isCoverageUnavailable = Boolean(unavailableFix || covUnavailableLog);
    const reason = unavailableFix?.steps?.scout_pick?.coverageReason ?? covUnavailableLog?.reason ?? 'no coverage summary in SonarQube';
    const scout = isCoverageUnavailable
      ? { coverage: 'unavailable', reason, testedPicks: 0, untestedRefused: 0, tirionCallsSaved: 0 }
      : { coverage: 'available', testedPicks, untestedRefused, tirionCallsSaved: untestedRefused };
    return { name: t.name, scout };
  });

  const folders = existsSync(shiftDir)
    ? readdirSync(shiftDir).filter((name) => FIX_DIR.test(name)).sort()
    : [];
  let twReady = 0;
  let twBlocked = 0;
  let twNotChecked = 0;
  for (const name of folders) {
    const tracePath = join(shiftDir, name, 'trace.json');
    if (!existsSync(tracePath)) {
      twNotChecked += 1;
      continue;
    }
    let traceEvents;
    try {
      traceEvents = JSON.parse(readFileSync(tracePath, 'utf8'));
    } catch {
      twNotChecked += 1;
      continue;
    }
    if (!Array.isArray(traceEvents) || traceEvents.length === 0) {
      twNotChecked += 1;
      continue;
    }
    try {
      const review = reviewCommunicationTrace(traceEvents);
      if (review.ready === true || review.status === 'ready') {
        twReady += 1;
      } else {
        twBlocked += 1;
      }
    } catch {
      twNotChecked += 1;
    }
  }

  const teamworkPerFix = {
    ready: twReady,
    total: folders.length,
    blocked: twBlocked,
    notChecked: twNotChecked,
  };

  let memoryRecalled = 0;
  let memoryPicks = 0;
  let usedPerFixSource = false;
  for (const state of states) {
    const pick = state.steps?.scout_pick ?? {};
    if (typeof pick.recalledMemories === 'number' || typeof pick.memoryPicks === 'number') {
      memoryRecalled += pick.recalledMemories ?? 0;
      memoryPicks += pick.memoryPicks ?? 0;
      usedPerFixSource = true;
      continue;
    }
    const folder = state._folderName ?? state.runId;
    const logPath = join(shiftDir, folder, 'log.jsonl');
    if (!existsSync(logPath)) continue;
    const event = readFileSync(logPath, 'utf8').split('\n').flatMap((line) => {
      try { return line.trim() ? [JSON.parse(line)] : []; } catch { return []; }
    }).find((line) => line.event === 'scout.memory' || line.recalled !== undefined);
    if (event) {
      memoryRecalled += event.recalled ?? 0;
      memoryPicks += event.picks ?? 0;
      usedPerFixSource = true;
    }
  }
  let memoryEvidence = usedPerFixSource;
  if (!usedPerFixSource) {
    const event = events.find((e) => e.event === 'scout.memory' || e.recalled !== undefined);
    if (event) {
      memoryRecalled += event.recalled ?? 0;
      memoryPicks += event.picks ?? 0;
      memoryEvidence = true;
    }
  }

  const writeEvents = [];
  for (const event of events) {
    if (event.event === 'shift.memory_written') writeEvents.push(event);
  }
  for (const state of states) {
    const folder = state._folderName ?? state.runId;
    const logPath = join(shiftDir, folder, 'log.jsonl');
    if (!existsSync(logPath)) continue;
    for (const line of readFileSync(logPath, 'utf8').split('\n')) {
      try {
        const event = line.trim() ? JSON.parse(line) : null;
        if (event?.event === 'memory.written') writeEvents.push(event);
      } catch {
        // torn line
      }
    }
  }
  const seenWrites = new Set();
  const loggedKinds = { 'weak-tests': 0, 'untested-line': 0, 'tirion-struggled': 0, 'proven': 0 };
  for (const event of writeEvents) {
    const key = [event.kind, event.file, event.target, event.message].map((v) => v ?? '').join('|');
    if (seenWrites.has(key)) continue;
    seenWrites.add(key);
    if (Object.hasOwn(loggedKinds, event.kind)) loggedKinds[event.kind] += 1;
  }
  const memory = memoryEvidence || seenWrites.size > 0
    ? {
        recalled: memoryRecalled,
        picks: memoryPicks,
        written: seenWrites.size,
        kinds: loggedKinds,
      }
    : null;

  return {
    tried: tried.length,
    proven: proven.length,
    refused: refused.length,
    crewErrorFixes: crewErrorFixes.length,
    crewErrorRetries,
    restarts,
    plannedKills,
    unplannedCrashes,
    tirionCalls: shiftJson.tirionCalls ?? usageFromStates.calls,
    spendUsd: shiftJson.spendUsd ?? usageFromStates.usd,
    commitsAhead,
    drillPassed: drill ? drill.passed === true : null,
    targets,
    targetsScout,
    teamworkPerFix,
    ...(memory ? { memory } : {}),
    ...(forecast ? { forecast } : {}),
    receipts: proven.map((s) => {
      const evidence = s.steps.prover_prove?.evidence ?? {};
      return {
        target: s.target ?? s.steps.scout_pick?.target ?? null,
        commit: s.steps.surgeon_fix?.commit ?? null,
        tests: evidence.tests?.passing ?? null,
        killed: evidence.mutation?.killed ?? null,
        total: evidence.mutation?.total ?? null,
        score: evidence.mutation?.score ?? null,
        sonar: evidence.sonar ? {
          issueGone: evidence.sonar.issueGone ?? null,
          newIssueCount: evidence.sonar.newIssueCount ?? null,
          gate: evidence.sonar.gate ?? null,
        } : null,
        stagingConfirmed: s.steps?.prover_land?.stagingConfirm?.issueClosed ?? null,
      };
    }),
  };
}

/** The facts JSON in the report's machine-readable block, or null. */
export function parseFactsBlock(markdown) {
  const start = markdown.lastIndexOf(FACTS_BLOCK_START);
  if (start === -1) return null;
  const end = markdown.indexOf(FACTS_BLOCK_END, start + FACTS_BLOCK_START.length);
  if (end === -1) return null;
  try {
    return JSON.parse(markdown.slice(start + FACTS_BLOCK_START.length, end));
  } catch {
    return null;
  }
}

function section(markdown, heading) {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start === -1) return null;
  const body = markdown.slice(start + heading.length + 2);
  const next = body.search(/^## /m);
  return next === -1 ? body : body.slice(0, next);
}

const firstNumber = (text, re) => {
  const m = re.exec(text ?? '');
  return m ? Number(m[1]) : null;
};

/** Numbers printed in the summary paragraph. */
export function parseSummary(markdown) {
  const text = section(markdown, SUMMARY_HEADING);
  return {
    tried: firstNumber(text, /(?<![0-9])(\d+) fix(?:es)? tried/),
    proven: firstNumber(text, /(?<![0-9])(\d+) proven/),
    refused: firstNumber(text, /(?<![0-9])(\d+) refused/),
    restarts: firstNumber(text, /(?<![0-9])(\d+) restarts?\b/),
    plannedKills: firstNumber(text, /(?<![0-9])(\d+) planned kills?\b/),
    unplannedCrashes: firstNumber(text, /(?<![0-9])(\d+) unplanned (?:crash|crashes)\b/),
    crewErrorRetries: firstNumber(text, /(?<![0-9])(\d+) Tirion runs? (?:were|was) retried after crew errors\b/) ?? 0,
  };
}

/** Rows of the receipts table: commit, tests passing, fake bugs killed/total. */
export function parseReceipts(markdown) {
  const text = section(markdown, RECEIPTS_HEADING) ?? '';
  const rows = text.split('\n').filter((l) => l.startsWith('|')).slice(2);
  return rows.map((row) => {
    const cells = row.split(/(?<!\\)\|/).map((c) => c.trim());
    const fake = /^(\d+)\/(\d+)$/.exec(cells[5] ?? '');
    const sonar = /issue gone (yes|no), (\d+) new, gate ([^,|]+)/.exec(cells[6] ?? '');
    return {
      commit: cells[3] ?? null,
      tests: firstNumber(cells[4], /^(\d+) passing/),
      killed: fake ? Number(fake[1]) : null,
      total: fake ? Number(fake[2]) : null,
      issueGone: sonar ? sonar[1] === 'yes' : null,
      newIssueCount: sonar ? Number(sonar[2]) : null,
      gate: sonar?.[3]?.trim() ?? null,
      staging: cells[7] ?? null,
    };
  });
}

/** PASSED / FAILED / no drill as printed in the fire-drill section: true, false or null. */
function parseDrill(markdown) {
  const text = section(markdown, DRILL_HEADING) ?? '';
  if (/Fire drill: PASSED/.test(text)) return true;
  if (/Fire drill: FAILED/.test(text)) return false;
  return null;
}

async function onStaging(git, commit, stagingBranch, targetDir) {
  try {
    await git(['merge-base', '--is-ancestor', commit, stagingBranch], targetDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-derives the report's key numbers from saved state (fix-NN/state.json, the shift log, drill.json and the target
 * repo's git) and compares them with (a) the facts block and (b) the numbers printed in the summary, the receipts
 * table and the fire-drill section.
 *
 * Evaluation hook: the return value is self-contained ({ passed, checked, mismatches }) and is what an external
 * evaluator (e.g. a later Future AGI evaluation of the morning report) needs; see evaluationRecord().
 *
 * @param {string} reportMarkdown
 * @param {string} shiftDir
 * @param {{git?: (args: string[]) => unknown, stagingBranch?: string}} [options]
 *   git runs in the target repo and throws when a command fails (merge-base --is-ancestor exits 1 when not contained).
 * @returns {Promise<{passed: boolean, checked: number, mismatches: {fact: string, report: unknown, saved: unknown}[]}>}
 */
export async function factCheck(reportMarkdown, shiftDir, options = {}) {
  const { git, stagingBranch = 'night-shift/staging', mainBranch = 'master', config } = options;
  const hasExplicitConfig = Object.hasOwn(options, 'config');
  const cfg = config ?? loadConfig();
  const saved = savedNumbers(shiftDir, {
    git,
    stagingBranch,
    mainBranch,
    ...(hasExplicitConfig ? { config } : {}),
  });
  const mismatches = [];
  let checked = 0;
  const compare = (fact, report, truth) => {
    checked += 1;
    const rVal = report ?? null;
    const tVal = truth ?? null;
    if (rVal !== tVal) mismatches.push({ fact, report: rVal, saved: tVal });
  };

  // (a) the facts block
  const block = parseFactsBlock(reportMarkdown);
  if (block) {
    for (const key of ['tried', 'proven', 'refused', 'restarts', 'plannedKills', 'unplannedCrashes']) {
      compare(`facts block: ${key}`, block.counts?.[key], saved[key]);
    }
    if (Object.hasOwn(block, 'tirionCalls')) compare('facts block: tirionCalls', block.tirionCalls, saved.tirionCalls);
    if (Object.hasOwn(block, 'spendUsd')) compare('facts block: spendUsd', block.spendUsd, saved.spendUsd);
    if (git && saved.commitsAhead !== null) {
      compare('facts block: commitsAhead', block.commitsAhead, saved.commitsAhead);
    }
    compare('facts block: drill passed', block.drill ? block.drill.passed : null, saved.drillPassed);
    const landed = (block.fixes ?? []).filter((f) => f.landed);
    compare('facts block: receipts', landed.length, saved.receipts.length);
    for (const r of saved.receipts) {
      const f = landed.find((x) => x.commit === r.commit);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} tests passing`, f?.testsPassing, r.tests);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} fake bugs killed`, f?.mutation?.killed, r.killed);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} fake bugs total`, f?.mutation?.total, r.total);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} mutation score`, f?.mutation?.score, r.score);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} issue gone`, f?.sonar?.issueGone, r.sonar?.issueGone);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} new issues`, f?.sonar?.newIssueCount, r.sonar?.newIssueCount);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} gate`, f?.sonar?.gate, r.sonar?.gate);
      compare(`facts block: receipt ${r.commit?.slice(0, 7)} staging confirmation`, f?.stagingConfirmed, r.stagingConfirmed);
    }
    if (Array.isArray(block.targets)) {
      for (const target of saved.targets) {
        const bTarget = block.targets.find((bt) => bt.name === target.name);
        compare(`facts block: target ${target.name} repository`, bTarget?.repo, target.repo);
        compare(`facts block: target ${target.name} staging branch`, bTarget?.stagingBranch, target.stagingBranch);
        compare(`facts block: target ${target.name} main branch`, bTarget?.mainBranch, target.mainBranch);
      }
      for (const tScout of saved.targetsScout) {
        const bTarget = block.targets.find((bt) => bt.name === tScout.name);
        if (bTarget?.scout) {
          compare(`facts block: target ${tScout.name} scout coverage`, bTarget.scout.coverage, tScout.scout.coverage);
          if (tScout.scout.coverage === 'available') {
            compare(`facts block: target ${tScout.name} scout testedPicks`, bTarget.scout.testedPicks, tScout.scout.testedPicks);
            compare(`facts block: target ${tScout.name} scout untestedRefused`, bTarget.scout.untestedRefused, tScout.scout.untestedRefused);
          } else {
            compare(`facts block: target ${tScout.name} scout reason`, bTarget.scout.reason, tScout.scout.reason);
          }
        }
      }
    }
    if (block.forecast || saved.forecast) compare('facts block: forecast', JSON.stringify(block.forecast), JSON.stringify(saved.forecast));
    if (block.teamworkPerFix && saved.teamworkPerFix) {
      compare('facts block: teamworkPerFix ready', block.teamworkPerFix.ready, saved.teamworkPerFix.ready);
      compare('facts block: teamworkPerFix total', block.teamworkPerFix.total, saved.teamworkPerFix.total);
      compare('facts block: teamworkPerFix blocked', block.teamworkPerFix.blocked, saved.teamworkPerFix.blocked);
    }
    if (block.memory && saved.memory) {
      compare('facts block: memory recalled', block.memory.recalled, saved.memory.recalled);
      compare('facts block: memory picks', block.memory.picks, saved.memory.picks);
      compare('facts block: memory written', block.memory.written, saved.memory.written);
      compare('facts block: memory weak-tests', block.memory.kinds?.['weak-tests'], saved.memory.kinds['weak-tests']);
      compare('facts block: memory untested-line', block.memory.kinds?.['untested-line'], saved.memory.kinds['untested-line']);
      compare('facts block: memory tirion-struggled', block.memory.kinds?.['tirion-struggled'], saved.memory.kinds['tirion-struggled']);
      compare('facts block: memory proven', block.memory.kinds?.['proven'], saved.memory.kinds['proven']);
    }
  } else {
    compare('facts block', 'missing', 'present');
  }

  // A landed fix is not proven merely because its ledger says so: the saved evidence
  // must contain a non-empty mutation run at the configured threshold and a passing
  // Sonar result. This keeps a truthful rendering from blessing a fabricated receipt.
  const minMutationScore = cfg.minMutationScore ?? 0.8;
  for (const r of saved.receipts) {
    // Older fixtures can legitimately lack proof detail; do not invent a failure for
    // them. If detail is present, however, every claimed proven receipt is checked.
    if (r.score === null && r.sonar === null) continue;
    const mutationValid = Number.isFinite(r.score) && r.total > 0 && r.killed / r.total >= minMutationScore &&
      r.sonar?.issueGone === true && r.sonar?.newIssueCount === 0 && r.sonar?.gate === 'OK';
    compare(`saved receipt ${r.commit?.slice(0, 7)} proof evidence`, mutationValid, true);
  }

  // (b) the printed numbers
  const summary = parseSummary(reportMarkdown);
  for (const key of ['tried', 'proven', 'refused', 'restarts', 'plannedKills', 'unplannedCrashes', 'crewErrorRetries']) compare(`summary: ${key}`, summary[key], saved[key]);
  compare('fire drill: passed', parseDrill(reportMarkdown), saved.drillPassed);
  const rows = parseReceipts(reportMarkdown);
  compare('receipts table: rows', rows.length, saved.receipts.length);
  for (const row of rows) {
    const r = saved.receipts.find((x) => row.commit && row.commit !== '-' && x.commit?.startsWith(row.commit));
    compare(`receipts table: commit ${row.commit}`, row.commit, r ? r.commit.slice(0, row.commit.length) : null);
    if (!r) continue;
    compare(`receipts table: ${row.commit} tests passing`, row.tests, r.tests);
    compare(`receipts table: ${row.commit} fake bugs killed`, row.killed, r.killed);
    compare(`receipts table: ${row.commit} fake bugs total`, row.total, r.total);
    compare(`receipts table: ${row.commit} Sonar issue gone`, row.issueGone, r.sonar?.issueGone);
    compare(`receipts table: ${row.commit} Sonar new issues`, row.newIssueCount, r.sonar?.newIssueCount);
    compare(`receipts table: ${row.commit} Sonar gate`, row.gate, r.sonar?.gate);
    const expectedStaging = r.stagingConfirmed === true ? 'yes' : r.stagingConfirmed === false ? 'no' : 'not recorded';
    compare(`receipts table: ${row.commit} staging confirmation`, row.staging, expectedStaging);
  }

  // every receipt commit is really on staging in the target repo
  if (saved.targetsScout) {
    for (const tScout of saved.targetsScout) {
      const s = tScout.scout;
      if (s.coverage === 'unavailable') {
        const expectedLine = `- ${tScout.name}: Scout: coverage unavailable: ${s.reason}`;
        compare(`printed report: target ${tScout.name} scout line`, reportMarkdown.includes(expectedLine), true);
      } else {
        const expectedLine = `- ${tScout.name}: Scout: coverage-aware: ${s.testedPicks} picks on tested lines, ${s.untestedRefused} untested lines refused before calling Tirion (Tirion calls saved: ${s.tirionCallsSaved})`;
        compare(`printed report: target ${tScout.name} scout line`, reportMarkdown.includes(expectedLine), true);
      }
    }
    for (const target of saved.targets) {
      const targetFacts = (parseFactsBlock(reportMarkdown)?.targets ?? []).find((t) => t.name === target.name);
      const proven = targetFacts?.proven ?? 0;
      if (proven > 0) {
        const expected = `Sign the ${target.stagingBranch} → ${target.mainBranch} pull request on ${target.repo}`;
        compare(`printed report: target ${target.name} repository and branches`, reportMarkdown.includes(expected), true);
      }
    }
  }

  if (saved.teamworkPerFix && reportMarkdown.includes('Teamwork check per fix:')) {
    const tPerFixMatch = /Teamwork check per fix: ready on (\d+) of (\d+) fixes; blocked on (\d+)(?: \(.*?\))?(?:; not checked (\d+))?/.exec(reportMarkdown);
    if (tPerFixMatch) {
      compare('printed report: teamworkPerFix ready', Number(tPerFixMatch[1]), saved.teamworkPerFix.ready);
      compare('printed report: teamworkPerFix total', Number(tPerFixMatch[2]), saved.teamworkPerFix.total);
      compare('printed report: teamworkPerFix blocked', Number(tPerFixMatch[3]), saved.teamworkPerFix.blocked);
    }
  }

  if (saved.forecast) {
    const f = saved.forecast;
    const accuracy = (kind) => {
      const a = f.accuracy[kind];
      return `The crew tried ${a.tried} issues the forecast called ${kind}: ${a.proven} proven, ${a.refused} refused, ${a.notFinished} not finished.`;
    };
    compare('printed report: forecast measured line', reportMarkdown.includes(`Measured at ${f.measuredAt.slice(0, 10)} ${f.measuredAt.slice(11, 19)} (IST): ${f.openIssues} issues in the queue; ${f.counts.provable} provable, ${f.counts.weak} weak, ${f.counts.impossible} impossible. Impossible issues were left alone because no fake bug can be planted on those lines. Issues refused on earlier nights are not counted.`), true);
    const accuracyLines = [];
    if (f.accuracy.provable.tried > 0) accuracyLines.push(accuracy('provable'));
    if (f.accuracy.weak.tried > 0) accuracyLines.push(accuracy('weak'));
    if (f.accuracy.unknown.tried > 0) accuracyLines.push(`${f.accuracy.unknown.tried === 1 ? '1 tried issue' : `${f.accuracy.unknown.tried} tried issues`} had no forecast.`);
    compare('printed report: forecast accuracy lines', accuracyLines.every((line) => reportMarkdown.includes(line)), true);
    for (const target of f.targets) compare(`printed report: forecast target ${target.name}`, reportMarkdown.includes(`| ${target.name} | ${target.provable} | ${target.weak} | ${target.impossible} | ${target.tried} | ${target.proven} |`), true);
    compare('printed report: forecast disclaimer', reportMarkdown.includes('The forecast only chooses the order of work; every fix still had to pass the full proof.'), true);
  }

  if (saved.memory) {
    const k = saved.memory.kinds ?? {};
    const memoryWord = (n) => n === 1 ? 'memory' : 'memories';
    const oldLine = `- Crew memory: recalled ${saved.memory.recalled} memories for ${saved.memory.picks} picks; wrote ${saved.memory.written} new memories (weak-tests ${k['weak-tests'] ?? 0}, untested-line ${k['untested-line'] ?? 0}, tirion-struggled ${k['tirion-struggled'] ?? 0}, proven ${k['proven'] ?? 0})`;
    const newLine = `- Crew memory: recalled ${saved.memory.recalled} ${memoryWord(saved.memory.recalled)} for ${saved.memory.picks} picks; wrote ${saved.memory.written} ${saved.memory.written === 1 ? 'new memory' : 'new memories'} (weak-tests ${k['weak-tests'] ?? 0}, untested-line ${k['untested-line'] ?? 0}, tirion-struggled ${k['tirion-struggled'] ?? 0}, proven ${k['proven'] ?? 0})`;
    compare('printed report: crew memory line', reportMarkdown.includes(oldLine) || reportMarkdown.includes(newLine), true);
  }

  if (git) {
    for (const r of saved.receipts) {
      const tObj = cfg.targets?.find((t) => t.name === r.target || t.key === r.target) ?? cfg.targets?.[0];
      const targetDir = tObj?.dir ?? cfg.targetDir;
      const targetStaging = tObj?.stagingBranch ?? stagingBranch ?? 'night-shift/staging';
      compare(`receipt ${r.commit?.slice(0, 7)} on ${targetStaging}`, true, r.commit ? await onStaging(git, r.commit, targetStaging, targetDir) : false);
    }
  }
  return { passed: mismatches.length === 0, checked, mismatches };
}

/**
 * Hook for a later external evaluation (Future AGI): one record holding the report, the fact-check result and the
 * saved numbers it was checked against. Not sent anywhere yet.
 */
export function evaluationRecord({ shiftId, reportMarkdown, result, shiftDir }) {
  return { kind: 'graveyard-shift.report.fact-check', shiftId, report: reportMarkdown, saved: savedNumbers(shiftDir), result };
}
