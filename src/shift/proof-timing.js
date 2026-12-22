/** Conservative, observation-only proof timing projection for Scout. */
export const DEFAULT_HANDOVER_RESERVE_SECONDS = 300;
export const REPORT_RESERVE_SECONDS = 600;
export const MIN_PROOF_TIMING_SAMPLES = 5;

function finitePositive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Projects a full proof duration from completed records for one target.
 * This helper is pure: it never decides whether an issue is eligible or changes ordering.
 */
export function projectProofTiming({
  records = [],
  target,
  remainingSeconds = null,
  minSamples = MIN_PROOF_TIMING_SAMPLES,
  handoverReserveSeconds = DEFAULT_HANDOVER_RESERVE_SECONDS,
} = {}) {
  const requiredSamples = Math.max(MIN_PROOF_TIMING_SAMPLES, Number.isInteger(minSamples) ? minSamples : MIN_PROOF_TIMING_SAMPLES);
  const durations = records
    .filter((record) => record?.target === target && record?.proofComplete === true && finitePositive(record.proofSeconds))
    .map((record) => record.proofSeconds)
    .sort((a, b) => a - b);
  const sampleCount = durations.length;
  const reserve = finitePositive(handoverReserveSeconds) ? handoverReserveSeconds : 0;
  const base = {
    timingSamples: sampleCount,
    timingSampleRequirement: requiredSamples,
    handoverReserveSeconds: reserve,
    remainingSeconds: Number.isFinite(remainingSeconds) ? Math.max(0, Math.ceil(remainingSeconds)) : null,
  };
  if (sampleCount < requiredSamples) {
    return { ...base, timingViable: false, timingDecision: 'deferred', timingReason: 'fewer than five valid full-proof samples', projectedSeconds: null, enoughTimeRemains: null };
  }
  const p90Index = Math.min(sampleCount - 1, Math.ceil(sampleCount * 0.9) - 1);
  const p90Seconds = durations[p90Index];
  const projectedSeconds = Math.ceil(p90Seconds + reserve);
  const enoughTimeRemains = base.remainingSeconds === null ? null : base.remainingSeconds >= projectedSeconds;
  return {
    ...base,
    timingViable: true,
    timingDecision: 'observed',
    timingReason: 'at least five valid full-proof samples',
    p90Seconds,
    projectedSeconds,
    enoughTimeRemains,
  };
}

/** Returns the configured command limit clipped to the live shift deadline, or null if expired. */
export function deadlineTimeoutMs(config, now = () => new Date()) {
  const configured = config?.commandTimeoutMs;
  if (!Number.isFinite(configured) || configured <= 0) return null;
  if (config?.deadline === undefined || config?.deadline === null) return configured;
  const deadline = Date.parse(config.deadline);
  const current = now()?.getTime?.();
  if (!Number.isFinite(deadline) || !Number.isFinite(current)) return configured;
  const remaining = deadline - current;
  if (remaining <= 0 || Math.floor(remaining) <= 0) return null;
  return Math.min(configured, Math.floor(remaining));
}

export function fullProofDuration(verdict) {
  if (!verdict || typeof verdict.startedAt !== 'string' || typeof verdict.finishedAt !== 'string') return null;
  const seconds = (Date.parse(verdict.finishedAt) - Date.parse(verdict.startedAt)) / 1000;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}
