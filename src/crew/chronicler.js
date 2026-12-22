import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CommandSubagentRunner,
  createAgentInteractionEvent,
  createAgentMessage,
  createContextLease,
  createShellSubagentProfile,
  LocalSandbox,
} from '@future-agi/omega-core';
import { interactionToTraceEvent } from '../run/run-dir.js';
import { isProviderLimit } from './surgeon.js';

export const CHRONICLER_ACTORS = Object.freeze({
  prover: Object.freeze({ id: 'prover', kind: 'agent', agentId: 'prover' }),
  chronicler: Object.freeze({ id: 'chronicler', kind: 'agent', agentId: 'chronicler' }),
  human: Object.freeze({ id: 'human', kind: 'user', userId: 'human' }),
});

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Creates Omega shell profile for Tirion as Chronicler worker.
 */
export function tirionChroniclerProfile(config, tempDir, options = {}) {
  const providerProfile = options.profile ?? config.tirionProviderProfile;
  const baseModel = options.model ?? config.tirionModel;
  return createShellSubagentProfile({
    id: 'tirion-chronicler',
    name: 'Tirion (Chronicler)',
    command: 'setpriv',
    args: [
      '--pdeathsig', 'KILL', '--',
      config.tirionBin,
      '--cd', tempDir,
      '--in-process',
      '--build-base-model', baseModel,
      '--access', 'workspace',
      '--max-model-requests', String(config.tirionMaxRequests),
      '--format', 'result-json',
      '--quiet',
      '--prompt', '-',
    ],
    env: { TIRION_BUILD_PROVIDER_PROFILE: providerProfile },
    timeoutMs: config.tirionTimeoutMs,
  });
}

export function buildChroniclerPrompt() {
  return [
    'Write "The night in a minute": 5–8 short, friendly sentences for a developer waking up.',
    'Rules:',
    '- Use ONLY numbers that appear in facts.json.',
    '- Make no new claims.',
    '- Mention the fire drill.',
    '- Mention the proven and refused counts.',
    '- Mention the planned kill if any.',
    '- Note: The fire drill (traps + bad fixes at clock-in) and the planned kill (a SIGKILL mid-shift) are different events; do not conflate them.',
    '  Example for fire drill: "The fire drill passed cleanly before real fixes began."',
    '  Example for planned kill: "1 planned kill was executed to verify crash recovery."',
    '- Mention what needs the human developer.',
    '- Output plain Markdown only.',
    '- Do not create, modify, or delete any files.',
  ].join('\n');
}

/**
 * Builds a deterministic fallback story from facts when model output is rejected.
 */
export function buildTemplateStory(facts) {
  const c = facts?.counts ?? {};
  const drillPassed = facts?.drill?.passed;
  const drillStr = facts?.drill
    ? (drillPassed ? 'The fire drill passed cleanly before real fixes began.' : `The fire drill failed (${facts.drill.reason ?? 'failed'}).`)
    : 'No fire drill ran tonight.';
  const killStr = (c.plannedKills ?? 0) > 0
    ? `${c.plannedKills} planned kill was executed to verify crash recovery.`
    : 'No planned kills were executed tonight.';
  const humanStr = facts?.drill && !facts.drill.passed
    ? 'The fire drill needs developer investigation before real fixes can resume.'
    : ((c.proven ?? 0) > 0 ? 'The staging pull request needs developer review and signature.' : 'No human action is required.');

  const sentences = [
    `Good morning! Here is the summary for shift ${facts?.shiftId ?? 'unknown'}.`,
    drillStr,
    `The crew tried ${c.tried ?? 0} fixes tonight: ${c.proven ?? 0} were proven and landed on staging, while ${c.refused ?? 0} were refused.`,
    killStr,
    `In total, ${c.crewErrorFixes ?? 0} fixes ended in crew errors and ${c.unplannedCrashes ?? 0} unplanned crashes occurred.`,
    humanStr,
  ];
  return sentences.join(' ');
}

/**
 * Collects all valid numbers (and formatted variants) present anywhere in facts.
 */
function collectFactsNumbers(facts) {
  const nums = new Set();
  const add = (val) => {
    if (typeof val === 'number' && Number.isFinite(val)) {
      nums.add(val);
      nums.add(round1(val));
      nums.add(Math.round(val));
      nums.add(Math.floor(val));
      nums.add(round1(val * 100));
      nums.add(round1(val / 100));
      // seconds conversions
      const min = val / 60;
      nums.add(round1(min));
      nums.add(Math.round(min));
      nums.add(Math.floor(min));
      const hours = val / 3600;
      nums.add(round1(hours));
      nums.add(Math.floor(hours));
      const remM = Math.round((val % 3600) / 60);
      nums.add(remM);
    } else if (typeof val === 'string') {
      for (const m of val.matchAll(/\b\d+(?:\.\d+)?\b/g)) {
        const v = Number.parseFloat(m[0]);
        if (Number.isFinite(v)) {
          nums.add(v);
          nums.add(round1(v));
        }
      }
    }
  };

  const walk = (obj) => {
    if (obj === null || obj === undefined) return;
    if (typeof obj === 'number' || typeof obj === 'string') {
      add(obj);
      return;
    }
    if (Array.isArray(obj)) {
      for (const item of obj) walk(item);
      return;
    }
    if (typeof obj === 'object') {
      for (const key of Object.keys(obj)) {
        walk(obj[key]);
      }
    }
  };

  walk(facts);
  return nums;
}

/**
 * Verifies that every number in story exists anywhere in facts.
 * @returns {{valid: boolean, offending: string[], reason?: string}}
 */
export function verifyStory(story, facts) {
  if (!story || typeof story !== 'string' || !story.trim()) {
    return { valid: false, offending: [], reason: 'empty story' };
  }
  let cleanStory = story.trim();
  while (/^#+\s+/.test(cleanStory)) {
    cleanStory = cleanStory.replace(/^#+\s+[^\n]*\n*/, '').trim();
  }
  if (cleanStory.length > 1200) {
    return { valid: false, offending: [], reason: `story too long (${cleanStory.length} chars > 1200)` };
  }

  const validNumbers = collectFactsNumbers(facts);
  const offending = [];

  // Match time format like 6h35 or 6h35m
  const timeRegex = /\b(\d+)h\s*(\d+)m?\b/gi;
  let match;
  while ((match = timeRegex.exec(cleanStory)) !== null) {
    const h = Number.parseInt(match[1], 10);
    const m = Number.parseInt(match[2], 10);
    const totalMin = h * 60 + m;
    const totalSec = totalMin * 60;
    if (!validNumbers.has(totalMin) && !validNumbers.has(totalSec) && !validNumbers.has(h) && !validNumbers.has(m)) {
      offending.push(match[0]);
    }
  }

  // Match percentages like 82%
  const pctRegex = /(?<![0-9])(\d+(?:\.\d+)?)%/g;
  while ((match = pctRegex.exec(cleanStory)) !== null) {
    const v = Number.parseFloat(match[1]);
    const decimalV = round1(v / 100);
    if (!validNumbers.has(v) && !validNumbers.has(decimalV) && !validNumbers.has(v / 100)) {
      offending.push(match[0]);
    }
  }

  // Match money like $12.34
  const moneyRegex = /\$(\d+(?:\.\d+)?)/g;
  while ((match = moneyRegex.exec(cleanStory)) !== null) {
    const v = Number.parseFloat(match[1]);
    if (!validNumbers.has(v)) {
      offending.push(match[0]);
    }
  }

  // Match standalone numbers
  const numRegex = /(?<![0-9])\b\d+(?:\.\d+)?\b/g;
  while ((match = numRegex.exec(cleanStory)) !== null) {
    const strVal = match[0];
    const idx = match.index;
    if (idx > 0 && cleanStory[idx - 1] === '$') continue;
    if (idx + strVal.length < cleanStory.length && cleanStory[idx + strVal.length] === '%') continue;
    if (idx + strVal.length < cleanStory.length && cleanStory[idx + strVal.length] === 'h') continue;
    if (idx > 0 && /[0-9]h\s*/i.test(cleanStory.slice(Math.max(0, idx - 3), idx))) continue;

    const v = Number.parseFloat(strVal);
    if (!validNumbers.has(v) && !validNumbers.has(round1(v))) {
      offending.push(strVal);
    }
  }

  if (offending.length > 0) {
    return { valid: false, offending, reason: `unrecognized numbers: ${offending.join(', ')}` };
  }
  return { valid: true, offending: [] };
}

/**
 * Creates trace events for Chronicler's context lease, handoff message, and response message.
 */
export function createChroniclerTraceEvents({ story, facts, runId = 'chronicler' }) {
  const contextLease = createContextLease({
    issuer: CHRONICLER_ACTORS.prover,
    holder: CHRONICLER_ACTORS.chronicler,
    permissions: ['read'],
    refs: [{ kind: 'file', id: 'facts.json' }],
  });
  const leaseEvent = interactionToTraceEvent(
    createAgentInteractionEvent('agent.context_lease.created', { contextLease }),
    runId
  );

  const handoffMessage = createAgentMessage({
    from: CHRONICLER_ACTORS.prover,
    to: CHRONICLER_ACTORS.chronicler,
    intent: 'handoff',
    content: { facts: 'facts.json' },
    contentSummary: 'night facts ready',
  });
  const handoffEvent = interactionToTraceEvent(
    createAgentInteractionEvent('agent.message.sent', { message: handoffMessage }),
    runId
  );

  const responseMessage = createAgentMessage({
    from: CHRONICLER_ACTORS.chronicler,
    to: CHRONICLER_ACTORS.human,
    intent: 'response',
    content: { story },
    contentSummary: story.length > 100 ? `${story.slice(0, 97)}...` : story,
  });
  const responseEvent = interactionToTraceEvent(
    createAgentInteractionEvent('agent.message.sent', { message: responseMessage }),
    runId
  );

  return [leaseEvent, handoffEvent, responseEvent];
}

/**
 * Runs Tirion as Chronicler worker to write the morning story from facts.
 */
export async function chronicle({ facts, config, runner, trace, provider, model }) {
  const tempDir = mkdtempSync(join(tmpdir(), 'chronicler-'));
  try {
    writeFileSync(join(tempDir, 'facts.json'), `${JSON.stringify(facts, null, 2)}\n`);

    const agentRunner = runner ?? new CommandSubagentRunner();
    const box = new LocalSandbox({ mode: 'local', root: tempDir, inheritEnv: false });

    let currentProvider = provider ?? (config?.useFallback ? 'fallback' : 'main');
    let currentProfile = currentProvider === 'fallback' ? config?.tirionFallbackProfile : config?.tirionProviderProfile;
    let currentModel = currentProvider === 'fallback' ? config?.tirionFallbackModel : config?.tirionModel;
    if (model) currentModel = model;

    let result = null;
    let out = null;
    let runError = null;

    const executeRun = async (prof, mod) => {
      try {
        const res = await agentRunner.run({
          task: buildChroniclerPrompt(),
          profile: tirionChroniclerProfile(config, tempDir, { profile: prof, model: mod }),
          sandbox: box,
          trace,
          parent: { agentId: 'chronicler' },
        });
        let parsed = null;
        try {
          parsed = JSON.parse(res?.stdout ?? '');
        } catch {
          parsed = null;
        }
        return { res, parsed, err: null };
      } catch (err) {
        return { res: null, parsed: null, err };
      }
    };

    ({ res: result, parsed: out, err: runError } = await executeRun(currentProfile, currentModel));

    const hasLimit = () => {
      const texts = [
        runError?.message ?? '',
        result?.stderr ?? '',
        out,
        out?.error ?? '',
        out?.outcome?.reason ?? '',
        out?.outcome?.status ?? '',
        out?.stop_reason ?? '',
        out?.stopReason ?? '',
        out?.status ?? '',
      ];
      return texts.some((t) => isProviderLimit(t));
    };

    let isLimit = hasLimit();
    const isFailed = Boolean(
      runError ||
      result?.timedOut ||
      result?.cancelled ||
      (result?.exitCode ?? 0) !== 0 ||
      out?.outcome?.status === 'error' ||
      out?.outcome?.status === 'failed' ||
      result?.status === 'failed' ||
      result?.status === 'error'
    );

    if (isFailed && isLimit && currentProvider === 'main' && config?.tirionFallbackProfile) {
      currentProvider = 'fallback';
      currentProfile = config.tirionFallbackProfile;
      currentModel = config.tirionFallbackModel;
      ({ res: result, parsed: out, err: runError } = await executeRun(currentProfile, currentModel));
    }

    const micros = out?.usage?.turn?.estimated_usd_micros;
    const tirion = {
      status: out?.outcome?.status ?? result?.status ?? (runError ? 'failed' : 'unknown'),
      usd: typeof micros === 'number' ? micros / 1e6 : null,
      seconds: typeof result?.durationMs === 'number' ? result.durationMs / 1000 : null,
      provider: currentProfile,
      providerRole: currentProvider,
      model: currentModel,
    };

    const rawText = out?.final_text ?? out?.result?.final_text ?? out?.outcome?.final_text ?? out?.result ?? (typeof result?.stdout === 'string' && !result.stdout.trim().startsWith('{') ? result.stdout : '');
    let cleanText = typeof rawText === 'string' ? rawText.trim() : '';
    while (/^#+\s+/.test(cleanText)) {
      cleanText = cleanText.replace(/^#+\s+[^\n]*\n*/, '').trim();
    }

    const verification = verifyStory(cleanText, facts);
    if (verification.valid) {
      return {
        story: cleanText,
        rejected: false,
        offending: [],
        tirion,
      };
    } else {
      const template = buildTemplateStory(facts);
      return {
        story: template,
        rejected: true,
        offending: verification.offending,
        reason: verification.reason,
        tirion,
      };
    }
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}
