/** Offline evidence helpers. These never mutate saved runs or target repositories. */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const locationOf = (mutant = {}) => ({
  start: mutant.location?.start ?? null,
  end: mutant.location?.end ?? null,
});

/** Preserve raw mutation identity; summaries must never silently turn a timeout into a kill. */
export function mutationIdentity(mutant = {}) {
  return {
    status: mutant.status ?? 'unknown',
    operator: mutant.mutatorName ?? mutant.operator ?? null,
    location: locationOf(mutant),
    replacement: mutant.replacement ?? null,
    raw: mutant,
  };
}

export function changedLineRangesFromPatch(patch = '') {
  return [...String(patch).matchAll(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,(\d+))?/gm)]
    .map((match) => [Number(match[1]), Number(match[1]) + Math.max(1, Number(match[2] ?? 1)) - 1]);
}

function mutationRange(mutation) {
  const line = mutation.location?.start?.line;
  return typeof line === 'number' ? [line, mutation.location?.end?.line ?? line] : null;
}

export function recurringMutationGroups(fixes = []) {
  const groups = new Map();
  for (const fix of fixes) {
    if (fix?.outcome === 'proven' || fix?.crewError || fix?.failedAt !== 'mutation') continue;
    const target = fix.target ?? 'unknown';
    const file = fix.changedFile ?? fix.issue?.file ?? 'unknown';
    const mutation = fix.mutation ?? {};
    const survivorList = mutation.survivors ?? [];
    const identities = survivorList.map(mutationIdentity);
    const identityKeys = identities.length ? identities.map((m) => [m.operator, ...((mutationRange(m) ?? ['?', '?'])), m.replacement].join('|')).sort() : ['none'];
    const revision = fix.commit ?? fix.sha ?? 'unknown-revision';
    const changedRange = fix.changedRange ?? fix.range ?? null;
    const key = [target, revision, file, JSON.stringify(changedRange), ...identityKeys].join('\u0000');
    const group = groups.get(key) ?? {
      target, revision, file, changedRange, reason: fix.reason ?? 'mutation refused', count: 0, ids: [],
      measured: 0, unknown: 0, survivors: identities, priority: 0,
    };
    group.count++;
    group.ids.push(fix.runId ?? `fix-${fix.n ?? '?'}`);
    if (mutation.total != null) group.measured++; else group.unknown++;
    group.priority = group.count * (identities.length || 1) + (mutation.total == null ? 0 : 1);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.priority - a.priority || a.file.localeCompare(b.file));
}

export function morningReview(fixes = [], { budgetSeconds = 900 } = {}) {
  const groups = recurringMutationGroups(fixes);
  let remaining = Math.max(0, Number(budgetSeconds) || 0);
  const queue = groups.map((group) => {
    const estimatedSeconds = Math.max(30, Number(group.count) * 30);
    const selected = estimatedSeconds <= remaining;
    if (selected) remaining -= estimatedSeconds;
    return { ...group, estimatedSeconds, selected, budgetReason: selected ? 'within budget' : 'deferred by time budget' };
  });
  return { budgetSeconds: Number(budgetSeconds), remainingSeconds: remaining, groups: queue };
}

export function morningReviewWindows(fixes = []) {
  return Object.fromEntries([60, 300, 900].map((seconds) => [seconds === 60 ? '1m' : seconds === 300 ? '5m' : '15m', morningReview(fixes, { budgetSeconds: seconds })]));
}

export function crossFixComparison(results = []) {
  return results.map((result) => ({ label: result.label ?? result.sha ?? 'unknown', sha: result.sha ?? null, provenance: result.provenance ?? 'unknown', tests: result.tests ?? null, mutation: result.mutation ?? null, status: result.status ?? 'unknown', unknowns: [...(result.unknowns ?? [])] }));
}

export function sharedQualifiedTests(results = []) {
  const qualified = results.filter((r) => r.status === 'measured' && r.tests?.exitCode === 0);
  return { qualifiedCandidates: qualified.map((r) => r.sha ?? r.label ?? null), count: qualified.length, testEvidence: qualified.map((r) => ({ sha: r.sha ?? null, command: r.tests?.command ?? null, passing: r.tests?.passing ?? null, provenance: r.provenance ?? 'unknown' })) };
}

export function behavioralCounterexample(original, candidate, cases = []) {
  const differences = [];
  for (const input of cases) {
    let before; let after;
    try { before = original(input); } catch (error) { before = { error: String(error?.message ?? error) }; }
    try { after = candidate(input); } catch (error) { after = { error: String(error?.message ?? error) }; }
    if (JSON.stringify(before) !== JSON.stringify(after)) differences.push({ input, before, after });
  }
  return { equivalent: differences.length === 0, differences };
}

export function syntheticMutationChallenge({ original, mutant, cases = [] }) {
  const result = behavioralCounterexample(original, mutant, cases);
  return { kind: 'synthetic-behavior-challenge', status: result.equivalent ? 'not-killed' : 'counterexample-found', ...result };
}

function reportCounts(report) {
  const mutants = Object.values(report?.files ?? {}).flatMap((file) => file?.mutants ?? []);
  return {
    killed: mutants.filter((m) => m.status === 'Killed').length,
    timeouts: mutants.filter((m) => m.status === 'Timeout').length,
    survived: mutants.filter((m) => m.status === 'Survived').length,
    noCoverage: mutants.filter((m) => m.status === 'NoCoverage').length,
    total: mutants.filter((m) => ['Killed', 'Timeout', 'Survived', 'NoCoverage'].includes(m.status)).length,
  };
}

export function syntheticReportChallenge(report, expected = {}) {
  const counts = reportCounts(report);
  const actual = { killed: counts.killed + counts.timeouts, survived: counts.survived, noCoverage: counts.noCoverage };
  return { kind: 'synthetic-report-challenge', actual, timeouts: counts.timeouts, total: counts.total, expected, pass: Object.entries(expected).every(([key, value]) => actual[key] === value), inspectable: true };
}

/** Six independent tamper cases: every mutation is checked against saved facts, not a previous render. */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function readJsonLines(file) {
  const entries = [];
  const malformed = [];
  for (const [index, line] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); }
    catch (error) { malformed.push(`log line ${index + 1}: ${error.message}`); }
  }
  return { entries, malformed };
}

const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const nonEmptyString = (value) => typeof value === 'string' && value.length > 0;

function actualRunEvidence(state, log, pointer) {
  const errors = [];
  const unknown = [];
  const steps = state?.steps;
  if (!isObject(steps)) return { errors: [`raw state is missing steps: ${pointer}`], unknown, identity: {} };

  const scout = steps.scout_pick;
  const issue = scout?.issue;
  if (!isObject(issue) || !nonEmptyString(issue.key) || !nonEmptyString(issue.rule) ||
      !nonEmptyString(issue.file) || !Number.isInteger(issue.line)) {
    unknown.push(`required scout_pick issue evidence missing: ${pointer}`);
  }
  const target = scout?.target ?? state.target;
  if (!nonEmptyString(target)) unknown.push(`required scout_pick target evidence missing: ${pointer}`);

  const fix = steps.surgeon_fix;
  if (!isObject(fix) || fix.ok !== true || !nonEmptyString(fix.baseCommit) || !nonEmptyString(fix.commit)) {
    unknown.push(`required surgeon_fix baseCommit/commit evidence missing: ${pointer}`);
  }
  const proof = steps.prover_prove;
  const evidence = proof?.evidence;
  const mutation = evidence?.mutation;
  const sonar = evidence?.sonar;
  if (!isObject(proof) || !isObject(evidence) || !isObject(evidence.tests) ||
      !isObject(mutation) || typeof mutation.killed !== 'number' || typeof mutation.total !== 'number' ||
      !isObject(sonar)) {
    unknown.push(`required prover_prove test/mutation/sonar evidence missing: ${pointer}`);
  }
  const analysis = sonar?.pullRequestScan?.analysisId ?? sonar?.analysisId ?? sonar?.gateAnalysisId;
  if (!nonEmptyString(analysis)) unknown.push(`required prover_prove scan analysis evidence missing: ${pointer}`);

  const land = steps.prover_land;
  if (!isObject(land) || land.outcome !== 'proven' || !nonEmptyString(land.stagingCommit ?? land.commit)) {
    unknown.push(`required prover_land commit/outcome evidence missing: ${pointer}`);
  }
  const receiptEvents = (log ?? []).filter((entry) => entry?.event === 'land.landed' || entry?.event === 'land.confirmed');
  if (land?.outcome === 'proven' && receiptEvents.length === 0) unknown.push(`required prover_land receipt log evidence missing: ${pointer}`);

  return {
    errors,
    unknown,
    identity: { target: target ?? null, issue: issue?.key ?? null, baseCommit: fix?.baseCommit ?? null, commit: fix?.commit ?? null, stagingCommit: land?.stagingCommit ?? land?.commit ?? null, analysis: analysis ?? null },
    outcome: land?.outcome ?? null,
  };
}

/**
 * Restarts, split into planned kills and unplanned crashes. Counted here, not with classifyKills in
 * src/report/facts.js, so the check stays independent and light. A crew error is handled, not a crash.
 */
function countRestarts(shiftLog) {
  const counts = { restarts: 0, plannedKills: 0, unplannedCrashes: 0 };
  let killsWaiting = 0;
  let supervisorRestarted = false;
  const restart = (planned) => {
    counts.restarts += 1;
    if (planned) killsWaiting -= 1;
    counts[planned ? 'plannedKills' : 'unplannedCrashes'] += 1;
  };
  for (const event of shiftLog ?? []) {
    if (event?.event === 'drill.kill') killsWaiting += 1;
    else if (event?.event === 'supervisor.restart') {
      restart(event.signal === 'SIGKILL' && killsWaiting > 0);
      supervisorRestarted = true;
    } else if (event?.event === 'shift.stale_lock') {
      // Without a supervisor restart first, the whole crew went down and was started again from outside.
      if (!supervisorRestarted) restart(killsWaiting > 0);
      supervisorRestarted = false;
    }
  }
  return counts;
}

function deriveRunMetrics(states, shiftLog) {
  const records = states.map(({ state }) => state);
  const tried = records.filter((s) => s?.steps?.scout_pick?.issue).length;
  const landings = records.map((s) => s?.steps?.prover_land).filter(Boolean);
  const proven = landings.filter((s) => s.outcome === 'proven').length;
  const refused = landings.filter((s) => s.outcome === 'refused').length;
  const crewErrors = landings.filter((s) => s.crewError === true).length + records.filter((s) => s?.crewError === true).length;
  return { tried, proven, refused, crewErrors, ...countRestarts(shiftLog) };
}

/**
 * Validate a receipt against independently supplied facts.  Structural validity alone is
 * not enough: the caller must provide the expected facts/identity for a receipt to be
 * considered verified.  This keeps a report from proving itself with copied fields.
 */
export function validateReceipt(receipt, expected = {}) {
  const required = ['schemaVersion', 'kind', 'generatedAt', 'command', 'evidence', 'policy', 'provenance', 'rawPointers', 'historicalLimitations'];
  const errors = required.filter((key) => receipt?.[key] === undefined);
  if (receipt?.schemaVersion !== 2) errors.push('schemaVersion');
  if (receipt?.kind !== 'offline-qualification-receipt') errors.push('kind');
  if (typeof receipt?.generatedAt !== 'string' || Number.isNaN(Date.parse(receipt.generatedAt))) errors.push('generatedAt');
  if (typeof receipt?.command !== 'string' || !receipt.command.trim()) errors.push('command');
  if (!receipt?.evidence || typeof receipt.evidence !== 'object' || Array.isArray(receipt.evidence)) errors.push('evidence');
  if (!receipt?.policy || typeof receipt.policy !== 'object' || Array.isArray(receipt.policy)) errors.push('policy');
  if (!receipt?.provenance || typeof receipt.provenance !== 'object' || Array.isArray(receipt.provenance)) errors.push('provenance');
  if (!Array.isArray(receipt?.rawPointers)) errors.push('rawPointers');
  if (!Array.isArray(receipt?.historicalLimitations)) errors.push('historicalLimitations');
  if (Array.isArray(receipt?.rawPointers) && new Set(receipt.rawPointers).size !== receipt.rawPointers.length) errors.push('duplicate rawPointers');

  const facts = expected.facts;
  if (facts) {
    const expectedMetrics = nightlyMetrics(facts);
    if (!sameJson(receipt.evidence?.metrics, expectedMetrics)) errors.push('count/crash metrics');
    const expectedPointers = (facts.fixes ?? []).map((fix) => fix.runId ? `${fix.runId}/state.json` : null).filter(Boolean);
    if (!sameJson(receipt.rawPointers, expectedPointers)) errors.push('rawPointers');
  }
  for (const [field, expectedValue] of Object.entries({
    target: expected.target,
    commit: expected.commit,
    scan: expected.scan,
  })) {
    if (expectedValue === undefined) continue;
    const actual = field === 'target' ? receipt.provenance?.target
      : field === 'commit' ? (receipt.provenance?.commit ?? receipt.evidence?.commit)
        : (receipt.provenance?.scan ?? receipt.evidence?.scan);
    if (!sameJson(actual, expectedValue)) errors.push(field);
  }
  if (expected.receiptKeys) {
    const keys = receipt.evidence?.receipts ?? [];
    const actualKeys = keys.map((item) => `${item.key ?? ''}|${item.text ?? ''}`);
    if (new Set(actualKeys).size !== actualKeys.length || !sameJson(actualKeys, expected.receiptKeys)) errors.push('duplicate receipts');
  }
  return { valid: errors.length === 0, missing: [...new Set(errors)], errors: [...new Set(errors)] };
}

function trustedPath(file, roots) {
  if (typeof file !== 'string' || !file || file.includes('\0')) return null;
  const absolute = resolve(file);
  for (const root of roots) {
    const base = resolve(root);
    const rel = relative(base, absolute);
    if ((rel && (rel.startsWith('..') || isAbsolute(rel))) || (!rel && absolute !== base)) continue;
    try {
      const realBase = realpathSync(base);
      const realFile = realpathSync(absolute);
      const realRel = relative(realBase, realFile);
      if (!realRel || (!realRel.startsWith('..') && !isAbsolute(realRel))) return realFile;
    } catch {
      // Missing paths remain unknown to the caller; existing symlinks cannot escape the trusted root.
    }
  }
  return null;
}

/**
 * Independently verifies an on-disk receipt and its referenced raw files. Missing raw evidence is unknown,
 * never verified. All paths are confined to caller-supplied trusted roots; this function never writes.
 */
export function verifyReceiptOnDisk({ receiptPath, trustedRoots = [] } = {}) {
  const roots = trustedRoots.map((root) => resolve(root));
  const result = { status: 'unknown', verified: false, errors: [], unknown: [], evidence: [] };
  const receiptFile = trustedPath(receiptPath, roots);
  if (!receiptFile || !existsSync(receiptPath)) {
    if (existsSync(receiptPath)) result.errors.push('receipt outside trusted roots or symlink escape');
    else result.unknown.push('receipt missing or outside trusted roots');
    return result;
  }
  let receipt;
  try { receipt = JSON.parse(readFileSync(receiptFile, 'utf8')); } catch (error) {
    result.errors.push(`receipt unreadable: ${error.message}`);
    return result;
  }
  const structural = validateReceipt(receipt);
  if (!structural.valid) result.errors.push(...structural.errors);
  const loaded = [];
  for (const pointer of receipt.rawPointers ?? []) {
    const direct = resolve(pointer);
    const relativePointer = resolve(dirname(receiptFile), pointer);
    const file = trustedPath(pointer, roots) ?? trustedPath(relativePointer, roots);
    if (!file && (pointer.includes('..') || existsSync(direct) || existsSync(relativePointer))) result.errors.push(`raw evidence outside trusted roots: ${pointer}`);
    else if (!file || !existsSync(file)) result.unknown.push(`raw evidence missing: ${pointer}`);
    else {
      try {
        if (pointer.endsWith('.jsonl')) {
          const parsed = readJsonLines(file);
          loaded.push({ pointer, value: parsed.entries, log: true });
          result.evidence.push(pointer);
          if (parsed.malformed.length) result.unknown.push(`unsupported/torn JSONL evidence: ${pointer}: ${parsed.malformed.join('; ')}`);
        } else {
          loaded.push({ pointer, value: JSON.parse(readFileSync(file, 'utf8')) });
          result.evidence.push(pointer);
        }
      } catch (error) { result.errors.push(`raw evidence unreadable: ${pointer}: ${error.message}`); }
    }
  }
  const stateEvidence = [];
  const logEvidence = [];
  for (const item of loaded) {
    const value = item.value;
    if (item.log) logEvidence.push({ pointer: item.pointer, entries: value });
    if (!item.log && item.pointer.endsWith('/state.json')) stateEvidence.push({ pointer: item.pointer, state: value });
    const rawReceipts = Array.isArray(value?.receipts) ? value.receipts : Array.isArray(value?.evidence?.receipts) ? value.evidence.receipts : [];
    const keys = rawReceipts.map((entry) => `${entry.key ?? ''}|${entry.text ?? ''}`);
    if (new Set(keys).size !== keys.length) result.errors.push(`duplicate receipts in raw evidence: ${item.pointer}`);
    if (value?.metrics && !sameJson(value.metrics, receipt.evidence?.metrics)) result.errors.push(`corrupted metrics in raw evidence: ${item.pointer}`);
    if (value?.scan && receipt.provenance?.scan && !sameJson(value.scan, receipt.provenance.scan)) result.errors.push(`scan mismatch in raw evidence: ${item.pointer}`);
  }
  const factsPointer = receipt.provenance?.factsPath;
  let facts = null;
  if (factsPointer) {
    const factsFile = trustedPath(factsPointer, roots);
    if (!factsFile || !existsSync(factsFile)) result.unknown.push(`facts missing: ${factsPointer}`);
    else { try { const input = JSON.parse(readFileSync(factsFile, 'utf8')); facts = input.facts ?? input; } catch (error) { result.errors.push(`facts unreadable: ${error.message}`); } }
  }
  if (facts) {
    const expected = nightlyMetrics(facts);
    if (!sameJson(receipt.evidence?.metrics, expected)) result.errors.push('metrics do not match independently loaded facts');
  } else if (stateEvidence.length) {
    const shiftLog = logEvidence.flatMap((entry) => entry.entries);
    const actual = deriveRunMetrics(stateEvidence, shiftLog);
    const reported = receipt.evidence?.metrics;
    for (const key of ['tried', 'proven', 'refused', 'crewErrors', 'restarts', 'plannedKills', 'unplannedCrashes']) {
      if (reported?.[key] !== actual[key]) result.errors.push(`metrics mismatch from actual run evidence: ${key}`);
    }
    const receiptEvidence = loaded.flatMap((item) => {
      if (item.log || !isObject(item.value)) return [];
      const receipts = Array.isArray(item.value.receipts)
        ? item.value.receipts
        : Array.isArray(item.value.evidence?.receipts) ? item.value.evidence.receipts : [];
      return receipts.map((receipt) => ({ ...receipt, pointer: item.pointer }));
    });
    for (const entry of stateEvidence) {
      const log = logEvidence
        .filter((item) => item.pointer.includes(entry.state?.runId ?? '__missing-run-id'))
        .flatMap((item) => item.entries);
      const checked = actualRunEvidence(entry.state, log, entry.pointer);
      result.errors.push(...checked.errors);
      result.unknown.push(...checked.unknown);
      entry.checked = checked;
      if (receipt.provenance?.target !== undefined && !sameJson(receipt.provenance.target, checked.identity.target)) result.errors.push(`receipt target mismatch: ${entry.pointer}`);
      if (receipt.provenance?.commit !== undefined && !sameJson(receipt.provenance.commit, checked.identity.commit)) result.errors.push(`receipt commit mismatch: ${entry.pointer}`);
      if (receipt.provenance?.scan !== undefined && !sameJson(receipt.provenance.scan, checked.identity.analysis)) result.errors.push(`receipt scan mismatch: ${entry.pointer}`);
      if (checked.outcome === 'proven' && !receiptEvidence.some((saved) =>
        String(saved.text ?? '').includes(String(checked.identity.stagingCommit ?? checked.identity.commit)))) {
        result.unknown.push(`required persisted receipt evidence missing: ${entry.pointer}`);
      }
    }
    const manifestPointer = receipt.provenance?.manifestPath ?? receipt.provenance?.expectedManifestPath ?? receipt.manifestPath;
    if (manifestPointer) {
      const manifestFile = trustedPath(manifestPointer, roots);
      if (!manifestFile || !existsSync(manifestFile)) result.unknown.push(`expected manifest missing: ${manifestPointer}`);
      else {
        try {
          const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
          const expectedRuns = Array.isArray(manifest.runs) ? manifest.runs : [manifest];
          for (const expected of expectedRuns) {
            const actual = stateEvidence.find((entry) => entry.state?.runId === expected.runId)?.checked?.identity;
            if (!actual) { result.unknown.push(`manifest run missing: ${expected.runId ?? '?'}`); continue; }
            for (const key of ['target', 'issue', 'baseCommit', 'commit', 'stagingCommit', 'analysis']) {
              if (expected[key] !== undefined && !sameJson(actual[key], expected[key])) result.errors.push(`manifest ${key} mismatch: ${expected.runId ?? '?'}`);
            }
          }
        } catch (error) { result.errors.push(`expected manifest unreadable: ${manifestPointer}: ${error.message}`); }
      }
    } else {
      result.unknown.push('actual run evidence has no externally expected manifest');
    }
  } else if (!loaded.length) result.unknown.push('no independently loadable raw facts');
  const repoRoot = receipt.provenance?.repoRoot && trustedPath(receipt.provenance.repoRoot, roots);
  const expectedCommit = receipt.provenance?.commit ?? receipt.provenance?.sourceRevision;
  if (expectedCommit && repoRoot && existsSync(resolve(repoRoot, '.git'))) {
    try {
      const actual = execFileSync('/usr/bin/git', ['--no-optional-locks', 'rev-parse', 'HEAD'], {
        cwd: repoRoot,
        encoding: 'utf8',
        env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_GLOBAL: '/dev/null' },
      }).trim();
      if (actual !== expectedCommit) result.errors.push('git identity/commit mismatch');
    } catch (error) { result.unknown.push(`git identity unavailable: ${error.message}`); }
  } else if (expectedCommit) result.unknown.push('git identity evidence not supplied');
  if (result.errors.length) result.status = 'unverified';
  else if (result.unknown.length) result.status = 'unknown';
  else { result.status = 'verified'; result.verified = true; }
  return result;
}

/** Six independent tamper cases. Each case is checked by the receipt validator against
 * the original facts and identity, rather than by comparing a value with itself. */
export function syntheticReportTamperChecks(facts = {}) {
  const baseline = receiptForExperiment({
    command: 'offline evidence fixture',
    facts,
    evidence: { metrics: nightlyMetrics(facts), receipts: [{ key: 'issue-1', text: 'receipt' }] },
    provenance: { target: facts.target ?? 'unknown-target', commit: facts.commit ?? 'unknown-commit', scan: facts.scan ?? 'not-run' },
    rawPointers: (facts.fixes ?? []).map((fix) => fix.runId ? `${fix.runId}/state.json` : null).filter(Boolean),
  });
  const expected = { facts, target: baseline.provenance.target, commit: baseline.provenance.commit, scan: baseline.provenance.scan, receiptKeys: ['issue-1|receipt'] };
  const cases = [
    ['count', (v) => { v.evidence.metrics.tried = (v.evidence.metrics.tried ?? 0) + 1; }],
    ['crash', (v) => { v.evidence.metrics.unplannedCrashes = (v.evidence.metrics.unplannedCrashes ?? 0) + 1; }],
    ['commit', (v) => { v.provenance.commit = 'tampered-commit'; }],
    ['scan', (v) => { v.provenance.scan = 'tampered-scan'; }],
    ['target', (v) => { v.provenance.target = 'tampered-target'; }],
    ['duplicate', (v) => { v.evidence.receipts.push({ key: 'issue-1', text: 'receipt' }); }],
  ];
  return cases.map(([name, mutate]) => {
    const copy = clone(baseline); mutate(copy);
    const validation = validateReceipt(copy, expected);
    return { name, detected: !validation.valid, independent: true, errors: validation.errors };
  });
}

export function nightlyMetrics(facts = {}) {
  const counts = facts.counts ?? {};
  const value = (key) => Object.hasOwn(counts, key) ? counts[key] : null;
  return { shiftId: facts.shiftId ?? null, tried: value('tried'), proven: value('proven'), refused: value('refused'), crewErrors: value('crewErrors') ?? value('crewErrorFixes'), wallClockSeconds: facts.wallClockSeconds ?? null, restarts: value('restarts'), plannedKills: value('plannedKills'), unplannedCrashes: value('unplannedCrashes'), coverage: 'saved facts only; no inferred coverage', definitions: { tried: 'saved issue-bearing ledger entries', proven: 'saved entries with outcome proven', refused: 'saved entries with outcome refused', crewErrors: 'saved crew error entries', wallClockSeconds: 'clock-out minus first saved shift event' } };
}

export function receiptForExperiment({ command, generatedAt = new Date().toISOString(), policy = {}, provenance = {}, rawPointers = [], historicalLimitations = [], evidence: suppliedEvidence = {}, facts, ...evidence }) {
  return { schemaVersion: 2, kind: 'offline-qualification-receipt', generatedAt, command, evidence: { ...suppliedEvidence, ...evidence }, policy, provenance, rawPointers, historicalLimitations, inspectable: true, network: 'offline/local checkout only' };
}
