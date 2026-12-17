import { McpHttpClient } from '@future-agi/omega-core';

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

function redact(text, token) {
  const s = String(text ?? '');
  return token ? s.split(token).join('***') : s;
}

/**
 * A Sonar MCP reader that only calls read-only tools. The token never appears in its errors.
 * @param {{url?: string, token?: string, client?: {callTool: Function}}} options
 */
export function createSonarMcpReader({ url, token, client } = {}) {
  const mcp = client ?? new McpHttpClient({ url, headers: { Authorization: `Bearer ${token}` } });
  return {
    async callTool(name, args = {}) {
      if (!ALLOWED.has(name)) {
        throw new Error(`Scout may not call ${name}`);
      }
      try {
        return await mcp.callTool(name, args);
      } catch (err) {
        throw new Error(`Sonar MCP ${name} failed: ${redact(err?.message ?? err, token)}`);
      }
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
    pageSize: 500,
  });
  const text = result?.content?.[0]?.text;
  if (result?.isError) throw new Error(`Sonar MCP error: ${text ?? 'unknown'}`);
  const data = JSON.parse(text);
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

/**
 * Picks one issue to fix on the staging branch: Sonar MCP first, Web API as fallback.
 * @returns {Promise<{issue: object|null, source: 'mcp'|'api', candidates: number}>}
 */
export async function scout({ config, mcpReader, sonarClient, exclude = [] }) {
  let raw;
  let source = 'mcp';
  try {
    raw = await issuesFromMcp(mcpReader, config);
  } catch {
    source = 'api';
    raw = await sonarClient.searchIssues({ projectKey: config.targetProjectKey, branch: config.stagingBranch });
  }
  const rules = new Set(config.allowedRules);
  const skip = new Set(exclude);
  const candidates = raw
    .filter((i) => rules.has(i.rule) && (i.status === undefined || i.status === 'OPEN') && !skip.has(i.key))
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : (a.line ?? 0) - (b.line ?? 0)));
  if (candidates.length === 0) return { issue: null, source, candidates: 0 };
  const { key, rule, file, line, message, hash } = candidates[0];
  const issue = { key, rule, file, line, message, ...(hash ? { hash } : {}) };
  return { issue, source, candidates: candidates.length };
}
