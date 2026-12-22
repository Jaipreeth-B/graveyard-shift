import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalIdentity } from '../config.js';
import { FileMemoryStore, createMemoryRecord } from '@future-agi/omega-memory';

export const CREW_MEMORY_OWNER = 'graveyard-shift';
export const CREW_MEMORY_SCOPE = 'user';
export const KINDS = Object.freeze(['weak-tests', 'untested-line', 'tirion-struggled', 'proven']);

/** Deterministic, bounded scheduler plan: repeated weak-test regions are deferred only for the same source/policy. */
export function buildSchedulerPlan(candidates = [], records = [], { sourceRevision = null, policy = null } = {}) {
  const policyKey = canonicalIdentity(policy ?? null);
  const knownIdentity = typeof sourceRevision === 'string' && sourceRevision.length > 0;
  const decisions = candidates.map((candidate) => {
    const matching = knownIdentity ? records.filter((record) => record.metadata?.file === candidate.file &&
      record.metadata?.kind === 'weak-tests' &&
      record.metadata?.sourceRevision === sourceRevision &&
      record.metadata?.policyKey === policyKey) : [];
    const fresh = candidate.freshEvidence === true || candidate.sourceRevision !== undefined && candidate.sourceRevision !== sourceRevision;
    return { key: candidate.key, file: candidate.file, repeatedFailures: matching.length, decision: matching.length >= 2 && !fresh ? 'defer-for-test-investigation' : 'eligible', reason: matching.length >= 2 && !fresh ? 'same source revision and policy repeated mutation weakness' : 'no repeated same-policy weakness' };
  });
  const deferred = new Set(decisions.filter((item) => item.decision !== 'eligible').map((item) => item.key));
  const ordered = [...candidates].sort((a, b) => Number(deferred.has(a.key)) - Number(deferred.has(b.key)) || String(a.file).localeCompare(String(b.file)) || (a.line ?? 0) - (b.line ?? 0));
  return { ordered, decisions, reason: decisions.some((item) => item.decision === 'defer-for-test-investigation') ? 'repeated mutation weaknesses prioritized for test investigation' : 'no repeated failure deferral' };
}

/**
 * Opens or creates the crew memory store at <runsDir>/crew-memory/records.json.
 */
export async function openCrewMemory({ config }) {
  const runsDir = config?.memoryRunsDir ?? config?.runsDir ?? 'runs';
  const memoryDir = join(runsDir, 'crew-memory');
  if (!existsSync(memoryDir)) {
    await mkdir(memoryDir, { recursive: true });
  }
  const filePath = join(memoryDir, 'records.json');
  const store = new FileMemoryStore(filePath, { encryption: false });
  await store.load?.();

  function getAllRecords() {
    return Array.from(store.records.values());
  }

  function hasRecord(shiftId, fix, kind) {
    const records = getAllRecords();
    return records.some(
      (r) =>
        r.metadata?.shiftId === shiftId &&
        r.metadata?.fix === fix &&
        (r.metadata?.kind === kind || (Array.isArray(r.tags) && r.tags.includes(kind)))
    );
  }

  async function recallForFile(file) {
    if (!file) return [];
    const records = getAllRecords();
    return records.filter((r) => {
      if (Array.isArray(r.tags) && (r.tags[1] === file || r.tags.includes(file))) {
        return true;
      }
      if (r.metadata?.file === file) {
        return true;
      }
      return false;
    });
  }

  async function writeRecord({ target, file, kind, content, shiftId, fix, sourceEvent, extraMetadata = {} }) {
    if (!KINDS.includes(kind)) {
      throw new Error(`Invalid memory kind: ${kind}`);
    }
    if (hasRecord(shiftId, fix, kind)) {
      return null;
    }
    const rec = createMemoryRecord({
      content,
      scope: CREW_MEMORY_SCOPE,
      ownerId: CREW_MEMORY_OWNER,
      tags: [target, file, kind],
      importance: 1,
      metadata: {
        shiftId,
        fix,
        kind,
        sourceEvent,
        file,
        target,
        ...extraMetadata,
      },
    });
    await store.put(rec);
    return rec;
  }

  async function writeMemoriesFromFixState(state, { shiftId, fixId, defaultTarget = 'validator.js', sourceRevision = null, policy = null, policyKey = null } = {}) {
    if (!state || typeof state !== 'object') return [];
    const sId = shiftId ?? state.shiftId ?? 'unknown-shift';
    const fId = fixId ?? state.runId ?? state._folderName ?? 'unknown-fix';

    const steps = state.steps ?? {};
    const scoutPick = steps.scout_pick ?? {};
    const surgeonFix = steps.surgeon_fix ?? {};
    const proverProve = steps.prover_prove ?? {};
    const proverLand = steps.prover_land ?? {};

    const target = state.target ?? scoutPick.target ?? defaultTarget;
    const issue = scoutPick.issue ?? {};
    const revision = sourceRevision ?? state.sourceRevision ?? scoutPick.sourceRevision ?? null;
    const identityPolicyKey = policyKey ?? state.policyKey ?? scoutPick.policyKey ?? (policy ? canonicalIdentity(policy) : null);
    const identityMetadata = { sourceRevision: revision, policyKey: identityPolicyKey, sourceRegion: issue.file ? `${issue.file}:${issue.line ?? '?'}` : null };
    const file = issue.file ?? surgeonFix.file ?? null;

    if (!file) return [];

    const written = [];

    // 1. Untested line refusal
    const isUntestedRefusal =
      scoutPick.untested === true ||
      proverLand.failedAt === 'scout' ||
      (surgeonFix.skipped === true && String(surgeonFix.reason ?? '').toLowerCase().includes('untested line'));

    if (isUntestedRefusal) {
      const lineStr = issue.line ? ` line ${issue.line}` : '';
      const rec = await writeRecord({
        target,
        file,
        kind: 'untested-line',
        content: `Scout refused uncovered${lineStr} in ${file}`,
        shiftId: sId,
        fix: fId,
        sourceEvent: 'scout_pick',
        extraMetadata: { ...identityMetadata, line: issue.line, rule: issue.rule },
      });
      if (rec) written.push(rec);
    }

    // 2. Tirion struggled
    const isTirionStruggled =
      (surgeonFix.ok === false && !surgeonFix.skipped) ||
      (surgeonFix.tirion && (surgeonFix.tirion.status === 'failed' || surgeonFix.tirion.status === 'error')) ||
      (surgeonFix.reason && (
        surgeonFix.reason.includes('step_limit') ||
        surgeonFix.reason.includes('recovery_exhausted') ||
        surgeonFix.reason.includes('changed nothing') ||
        surgeonFix.reason.includes('touched other files') ||
        surgeonFix.reason.includes('changed') ||
        surgeonFix.reason.includes('error') ||
        surgeonFix.reason.includes('gave up')
      ));

    if (isTirionStruggled) {
      const reason = surgeonFix.reason ?? surgeonFix.tirion?.status ?? 'failed';
      const rec = await writeRecord({
        target,
        file,
        kind: 'tirion-struggled',
        content: `Tirion struggled on ${file}: ${reason}`,
        shiftId: sId,
        fix: fId,
        sourceEvent: 'surgeon_fix',
        extraMetadata: { ...identityMetadata, reason, rule: issue.rule },
      });
      if (rec) written.push(rec);
    }

    // 3. Weak tests (mutation refusal)
    const isWeakTests =
      proverLand.failedAt === 'mutation' ||
      (proverProve.proven === false && proverProve.failedAt === 'mutation');

    if (isWeakTests) {
      const mut = proverProve.evidence?.mutation ?? {};
      const killed = mut.killed ?? '?';
      const total = mut.total ?? '?';
      const score = typeof mut.score === 'number' ? `${Math.round(mut.score * 100)}%` : '?';
      const reason = proverProve.reason ?? proverLand.reason ?? `mutation score ${score}`;
      const rec = await writeRecord({
        target,
        file,
        kind: 'weak-tests',
        content: `Mutation testing refused ${file} (killed ${killed}/${total}, score ${score}): ${reason}`,
        shiftId: sId,
        fix: fId,
        sourceEvent: 'prover_prove',
        extraMetadata: { ...identityMetadata, killed: mut.killed, total: mut.total, score: mut.score, reason },
      });
      if (rec) written.push(rec);
    }

    // 4. Proven fix
    const isProven =
      proverLand.outcome === 'proven' ||
      proverLand.landed === true;

    if (isProven) {
      const linesChanged = surgeonFix.linesChanged ?? 0;
      const rule = issue.rule ?? 'unknown-rule';
      const rec = await writeRecord({
        target,
        file,
        kind: 'proven',
        content: `Proven fix on ${file} for ${rule}: changed ${linesChanged} lines`,
        shiftId: sId,
        fix: fId,
        sourceEvent: 'prover_land',
        extraMetadata: { ...identityMetadata, rule, linesChanged, commit: surgeonFix.commit ?? proverLand.stagingCommit },
      });
      if (rec) written.push(rec);
    }

    return written;
  }

  async function planCandidates(candidates, options = {}) {
    return buildSchedulerPlan(candidates, getAllRecords(), options);
  }

  return {
    store,
    filePath,
    getAllRecords,
    hasRecord,
    recallForFile,
    planCandidates,
    writeRecord,
    writeMemoriesFromFixState,
  };
}
