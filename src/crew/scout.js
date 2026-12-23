import { McpHttpClient } from '@future-agi/omega-core';
import { isPathAllowed, policyKeyFor, sourceRevisionFor } from '../config.js';
import { openCrewMemory } from './memory.js';

/** The read-only Sonar MCP tools Scout may call. */
export const SONAR_MCP_READ_ONLY_TOOLS = Object.freeze([
  'search_sonar_issues_in_projects',
  'get_project_quality_gate_status',
  'show_rule',
  'list_branches',
  'get_component_measures',
  'get_file_coverage_details',
]);

const ALLOWED = new Set(SONAR_MCP_READ_ONLY_TOOLS);
const MAX_FALLBACK_REASON = 300;
/** The most issues one MCP call returns; a full page can mean there are more. */
const MCP_PAGE_SIZE = 500;

function redact(text, token) {
  const s = String(text ?? '');
  return token ? s.split(token).join('***') : s;
}

/**
 * A Sonar MCP reader that only calls read-only tools. The token never appears in its errors.
 * SonarQube Cloud needs the organization, sent as the SONARQUBE_ORG header.
 * @param {{url?: string, token?: string, organization?: string, client?: {callTool: Function}}} options
 */
export function createSonarMcpReader({ url, token, organization, client } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  if (organization) headers.SONARQUBE_ORG = organization;
  const mcp = client ?? new McpHttpClient({ url, headers });
  return {
    async callTool(name, args = {}) {
      if (!ALLOWED.has(name)) {
        throw new Error(`Scout may not call ${name}`);
      }
      let result;
      try {
        result = await mcp.callTool(name, args);
      } catch (err) {
        throw new Error(`Sonar MCP ${name} failed: ${redact(err?.message ?? err, token)}`);
      }
      if (result?.isError) {
        const text = (result.content ?? []).map((c) => c?.text).filter(Boolean).join('\n') || 'unknown error';
        throw new Error(`Sonar MCP ${name} failed: ${redact(text, token)}`);
      }
      return result;
    },
  };
}

function fileOf(component) {
  const c = component ?? '';
  const idx = c.indexOf(':');
  return idx === -1 ? c : c.slice(idx + 1);
}

async function issuesFromMcp(mcpReader, config) {
  if (!mcpReader) throw new Error('no MCP reader');
  const result = await mcpReader.callTool('search_sonar_issues_in_projects', {
    projectKeys: [config.targetProjectKey],
    branch: config.stagingBranch,
    pageSize: MCP_PAGE_SIZE,
  });
  const text = result?.content?.[0]?.text;
  if (result?.isError) throw new Error(`Sonar MCP error: ${text ?? 'unknown'}`);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Sonar MCP result is not JSON: ${String(text ?? '').slice(0, 100)}`);
  }
  if (!Array.isArray(data?.issues)) throw new Error('Sonar MCP result has no issues array');
  return data.issues.map((i) => ({
    key: i.key,
    rule: i.rule,
    file: fileOf(i.component),
    line: i.textRange?.startLine ?? i.line,
    message: i.message,
    status: i.status,
    ...(i.hash ? { hash: i.hash } : {}),
  }));
}

/** Adds the issues a full MCP page left out, from the paged Web API. Keeps the MCP page when the API is down. */
async function topUpFullPage(raw, sonarClient, config) {
  if (raw.length < MCP_PAGE_SIZE || typeof sonarClient?.searchIssues !== 'function') return raw;
  try {
    const all = await sonarClient.searchIssues({ projectKey: config.targetProjectKey, branch: config.stagingBranch });
    const seen = new Set(raw.map((i) => i.key));
    return [...raw, ...all.filter((i) => !seen.has(i.key))];
  } catch {
    return raw;
  }
}

/**
 * Picks one issue to fix on the staging branch: Sonar MCP first, Web API as fallback.
 * When it falls back, `fallbackReason` holds the MCP error (token redacted, at most 300 chars).
 * @returns {Promise<{issue: object|null, source: 'mcp'|'api', candidates: number, fallbackReason?: string}>}
 */
export async function scout({ config, mcpReader, sonarClient, exclude = [], token, crewMemory, adaptiveOrder }) {
  const sourceRevision = config.sourceRevision ?? sourceRevisionFor(config);
  const policyKey = config.policyKey ?? policyKeyFor(config);
  let raw;
  let source = 'mcp';
  let fallbackReason;
  try {
    raw = await topUpFullPage(await issuesFromMcp(mcpReader, config), sonarClient, config);
  } catch (err) {
    source = 'api';
    fallbackReason = redact(err?.message ?? err, token).slice(0, MAX_FALLBACK_REASON);
    raw = await sonarClient.searchIssues({ projectKey: config.targetProjectKey, branch: config.stagingBranch });
  }
  const extra = fallbackReason === undefined ? {} : { fallbackReason };
  const rules = new Set(config.allowedRules);
  const skip = new Set(exclude);
  let skippedPaths = 0;
  let candidates = [];
  for (const i of raw) {
    const file = i.file ?? fileOf(i.component);
    if (!rules.has(i.rule) || (i.status !== undefined && i.status !== 'OPEN') || skip.has(i.key)) {
      continue;
    }
    if (!isPathAllowed(file, config)) {
      skippedPaths++;
      continue;
    }
    candidates.push({ ...i, file });
  }
  candidates.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : (a.line ?? 0) - (b.line ?? 0)));
  const totalChecked = raw.filter((i) => i.status === undefined || i.status === 'OPEN').length;

  let memStore = crewMemory;
  if (!memStore && config) {
    try {
      memStore = await openCrewMemory({ config });
    } catch {
      memStore = null;
    }
  }

  const memoryCache = new Map();
  let totalRecalled = 0;
  let picksCount = 0;

  if (memStore) {
    const candidateFiles = [...new Set(candidates.map((c) => c.file))];
    for (const f of candidateFiles) {
      let recs = [];
      try {
        recs = await memStore.recallForFile(f);
      } catch {
        recs = [];
      }
      memoryCache.set(f, recs);
      totalRecalled += recs.length;
      picksCount++;
    }
  }

  for (const c of candidates) {
    const mems = (memoryCache.get(c.file) ?? []).filter((record) => {
      if (!sourceRevision) return true;
      return record.metadata?.sourceRevision === sourceRevision && record.metadata?.policyKey === policyKey;
    });
    const provenCount = mems.filter((m) => m.metadata?.kind === 'proven' || m.tags?.includes('proven')).length;
    const weakCount = sourceRevision
      ? mems.filter((m) => m.metadata?.kind === 'weak-tests' || m.tags?.includes('weak-tests')).length
      : 0;
    c.hasProvenMemory = provenCount > 0;
    c.has2PlusWeakTests = weakCount >= 2;
  }

  if (candidates.length === 0) return { issue: null, source, candidates: 0, skippedPaths, totalChecked, ...extra };

  const orderAdaptively = (items) => {
    if (typeof adaptiveOrder !== 'function') return items;
    try {
      const ordered = adaptiveOrder(items);
      const unique = Array.isArray(ordered) && ordered.length === items.length && new Set(ordered).size === items.length;
      return unique && ordered.every((item) => items.includes(item)) ? ordered : items;
    } catch {
      // Adaptive scheduling is opt-in and advisory; an unavailable observation never blocks Scout.
      return items;
    }
  };

  let schedulerPlan = null;
  if (memStore?.planCandidates) {
    try {
      schedulerPlan = await memStore.planCandidates(candidates, {
        sourceRevision,
        policy: { allowedRules: config.allowedRules, allowedPaths: config.allowedPaths },
      });
      candidates = schedulerPlan.ordered;
    } catch {
      schedulerPlan = null;
    }
  }

  const applyLearnedPriority = (items) => {
    if (!schedulerPlan) return items;
    const deferred = new Set(schedulerPlan.decisions.filter((item) => item.decision !== 'eligible').map((item) => item.key));
    return [...items.filter((item) => !deferred.has(item.key)), ...items.filter((item) => deferred.has(item.key))];
  };

  if (source === 'api' || !mcpReader) {
    candidates.sort((a, b) => {
      if (a.hasProvenMemory !== b.hasProvenMemory) {
        return a.hasProvenMemory ? -1 : 1;
      }
      if (a.has2PlusWeakTests !== b.has2PlusWeakTests) {
        return a.has2PlusWeakTests ? 1 : -1;
      }
      if (a.file !== b.file) {
        return a.file < b.file ? -1 : 1;
      }
      return (a.line ?? 0) - (b.line ?? 0);
    });
    candidates = applyLearnedPriority(orderAdaptively(candidates));
    const { key, rule, file, line, message, hash } = candidates[0];
    const issue = { key, rule, file, line, message, ...(hash ? { hash } : {}) };
    return {
      issue,
      source,
      candidates: candidates.length,
      skippedPaths,
      totalChecked,
      coverage: 'unavailable',
      coverageReason: fallbackReason || 'no MCP reader',
      recalledMemories: totalRecalled,
      memoryPicks: picksCount,
      ...(schedulerPlan ? { schedulerPlan } : {}),
      ...(sourceRevision ? { sourceRevision, policyKey } : {}),
      ...extra,
    };
  }

  const uniqueFiles = [...new Set(candidates.map((c) => c.file))];
  const filesToFetch = uniqueFiles.slice(0, 40);
  const coverageCache = new Map();
  let coverageErrorReason = null;
  let anySummaryFound = false;
  let maxCoverableLines = 0;

  for (const f of filesToFetch) {
    try {
      const result = await mcpReader.callTool('get_file_coverage_details', {
        key: `${config.targetProjectKey}:${f}`,
        branch: config.stagingBranch,
      });
      let data = null;
      if (typeof result?.content?.[0]?.text === 'string') {
        try {
          data = JSON.parse(result.content[0].text);
        } catch {
          data = null;
        }
      } else if (result && typeof result === 'object' && (result.summary || result.uncoveredLines)) {
        data = result;
      }
      if (data?.summary && typeof data.summary === 'object') {
        anySummaryFound = true;
        const coverable = data.summary.coverableLines ?? 0;
        if (coverable > maxCoverableLines) {
          maxCoverableLines = coverable;
        }
        const uncoveredLines = Array.isArray(data.uncoveredLines) ? data.uncoveredLines : [];
        coverageCache.set(f, {
          summary: data.summary,
          uncoveredLines,
          fileCoveragePercent: data.summary.lineCoveragePercent ?? 0,
        });
      }
    } catch (err) {
      if (!coverageErrorReason) {
        coverageErrorReason = redact(err?.message ?? err, token).slice(0, MAX_FALLBACK_REASON);
      }
    }
  }

  if (!anySummaryFound || maxCoverableLines === 0 || coverageCache.size === 0) {
    const reason = coverageErrorReason || (!anySummaryFound ? 'no coverage summary in SonarQube' : 'coverableLines is 0 for all candidate files');
    candidates.sort((a, b) => {
      if (a.hasProvenMemory !== b.hasProvenMemory) {
        return a.hasProvenMemory ? -1 : 1;
      }
      if (a.has2PlusWeakTests !== b.has2PlusWeakTests) {
        return a.has2PlusWeakTests ? 1 : -1;
      }
      if (a.file !== b.file) {
        return a.file < b.file ? -1 : 1;
      }
      return (a.line ?? 0) - (b.line ?? 0);
    });
    candidates = applyLearnedPriority(orderAdaptively(candidates));
    const { key, rule, file, line, message, hash } = candidates[0];
    const issue = { key, rule, file, line, message, ...(hash ? { hash } : {}) };
    return {
      issue,
      source,
      candidates: candidates.length,
      skippedPaths,
      totalChecked,
      coverage: 'unavailable',
      coverageReason: reason,
      recalledMemories: totalRecalled,
      memoryPicks: picksCount,
      ...(schedulerPlan ? { schedulerPlan } : {}),
      ...(sourceRevision ? { sourceRevision, policyKey } : {}),
      ...extra,
    };
  }

  for (const c of candidates) {
    const cov = coverageCache.get(c.file);
    if (cov) {
      c.lineCoveragePercent = cov.fileCoveragePercent;
      const uncoveredSet = new Set(cov.uncoveredLines);
      c.isUntested = uncoveredSet.has(c.line);
      c.uncoveredLines = cov.uncoveredLines;
    } else {
      c.lineCoveragePercent = 0;
      c.isUntested = false;
      c.uncoveredLines = [];
    }
  }

  candidates.sort((a, b) => {
    if (a.isUntested !== b.isUntested) {
      return a.isUntested ? 1 : -1;
    }
    if (a.lineCoveragePercent !== b.lineCoveragePercent) {
      return b.lineCoveragePercent - a.lineCoveragePercent;
    }
    if (a.hasProvenMemory !== b.hasProvenMemory) {
      return a.hasProvenMemory ? -1 : 1;
    }
    if (a.has2PlusWeakTests !== b.has2PlusWeakTests) {
      return a.has2PlusWeakTests ? 1 : -1;
    }
    if (a.file !== b.file) {
      return a.file < b.file ? -1 : 1;
    }
    return (a.line ?? 0) - (b.line ?? 0);
  });

  candidates = applyLearnedPriority(orderAdaptively(candidates));
  const best = candidates[0];
  const issue = { key: best.key, rule: best.rule, file: best.file, line: best.line, message: best.message, ...(best.hash ? { hash: best.hash } : {}) };
  return {
    issue,
    source,
    candidates: candidates.length,
    skippedPaths,
    totalChecked,
    coverage: 'available',
    coverageEvidence: {
      fileCoveragePercent: best.lineCoveragePercent,
      uncoveredLines: best.uncoveredLines,
    },
    recalledMemories: totalRecalled,
    memoryPicks: picksCount,
    ...(best.isUntested ? { untested: true } : {}),
    ...(sourceRevision ? { sourceRevision, policyKey } : {}),
    ...extra,
  };
}
