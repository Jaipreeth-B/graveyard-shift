import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { SONAR_MCP_READ_ONLY_TOOLS, createSonarMcpReader, scout } from '../src/crew/scout.js';

const config = loadConfig({ HOME: '/home/x', TARGET_PROJECT_KEY: 'proj', STAGING_BRANCH: 'stage' });

const mcpIssues = [
  { key: 'AAA-zzz-0001', rule: 'javascript:S7773', component: 'proj:src/b.js', message: 'b', status: 'OPEN', textRange: { startLine: 3 } },
  { key: 'AAA-zzz-0002', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a9', status: 'OPEN', textRange: { startLine: 9 } },
  { key: 'AAA-zzz-0003', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a2', textRange: { startLine: 2 }, hash: 'h3' },
  { key: 'AAA-zzz-0004', rule: 'javascript:S1000', component: 'proj:src/a.js', message: 'other rule', status: 'OPEN', textRange: { startLine: 1 } },
  { key: 'AAA-zzz-0005', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'closed', status: 'CLOSED', textRange: { startLine: 1 } },
];

function fakeReader(issues, coverageByFile) {
  const calls = [];
  return {
    calls,
    async callTool(name, args) {
      calls.push({ name, args });
      if (name === 'search_sonar_issues_in_projects') {
        return { content: [{ type: 'text', text: JSON.stringify({ issues }) }] };
      }
      if (name === 'get_file_coverage_details') {
        const file = args.key.split(':').slice(1).join(':');
        const cov = coverageByFile?.[file] ?? { summary: { lineCoveragePercent: 100, coverableLines: 10 }, uncoveredLines: [] };
        return { content: [{ type: 'text', text: JSON.stringify(cov) }] };
      }
    },
  };
}

const noApi = { searchIssues: async () => assert.fail('API must not be called') };

test('scout picks the first allowed open issue from MCP', async () => {
  const reader = fakeReader(mcpIssues);
  const out = await scout({ config, mcpReader: reader, sonarClient: noApi });
  assert.equal(reader.calls[0].name, 'search_sonar_issues_in_projects');
  assert.deepEqual(reader.calls[0].args, { projectKeys: ['proj'], branch: 'stage', pageSize: 500 });
  assert.equal(out.source, 'mcp');
  assert.equal(out.candidates, 3);
  assert.deepEqual(out.issue, {
    key: 'AAA-zzz-0003', rule: 'javascript:S7773', file: 'src/a.js', line: 2, message: 'a2', hash: 'h3',
  });
});

test('scout tops up a full MCP page from the paged Web API so later issues are not hidden', async () => {
  // Real case: geodesy had 618 open issues on 2026-12-22 and MCP returned only the first 500.
  const page = Array.from({ length: 500 }, (_, i) => (
    { key: `OTHER-${i}`, rule: 'javascript:S1000', component: 'proj:src/a.js', message: 'other', status: 'OPEN', textRange: { startLine: i + 1 } }));
  const hidden = { key: 'HIDDEN', rule: 'javascript:S7773', file: 'src/z.js', line: 7, message: 'hidden', status: 'OPEN', tags: [] };
  const queries = [];
  const sonarClient = { searchIssues: async (q) => { queries.push(q); return [{ key: 'OTHER-0', rule: 'javascript:S1000', file: 'src/a.js', line: 1, status: 'OPEN' }, hidden]; } };
  const out = await scout({ config, mcpReader: fakeReader(page), sonarClient });
  assert.equal(out.issue?.key, 'HIDDEN');
  assert.equal(out.source, 'mcp');
  assert.equal(out.totalChecked, 501);
  assert.deepEqual(queries, [{ projectKey: 'proj', branch: 'stage' }]);

  // The Web API being down must not lose the MCP page.
  const withPick = [...page.slice(1), { ...mcpIssues[0] }];
  const down = { searchIssues: async () => { throw new Error('down'); } };
  assert.equal((await scout({ config, mcpReader: fakeReader(withPick), sonarClient: down })).issue.key, 'AAA-zzz-0001');
});

test('adaptive Scout reorders deferred overlaps after eligible issues and falls back when all defer', async () => {
  const issues = [
    { key: 'DEFER', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'defer', status: 'OPEN', textRange: { startLine: 2 } },
    { key: 'KEEP', rule: 'javascript:S7773', component: 'proj:src/b.js', message: 'keep', status: 'OPEN', textRange: { startLine: 3 } },
  ];
  const ordered = await scout({
    config, mcpReader: fakeReader(issues), sonarClient: noApi,
    adaptiveOrder: (candidates) => [...candidates.filter((c) => c.key !== 'DEFER'), ...candidates.filter((c) => c.key === 'DEFER')],
  });
  assert.equal(ordered.issue.key, 'KEEP');

  const fallback = await scout({
    config, mcpReader: fakeReader(issues), sonarClient: noApi,
    adaptiveOrder: () => [],
  });
  assert.equal(fallback.issue.key, 'DEFER');

  const duplicate = await scout({
    config, mcpReader: fakeReader(issues), sonarClient: noApi,
    adaptiveOrder: (items) => [items[0], items[0]],
  });
  assert.equal(duplicate.issue.key, 'DEFER');
});

test('scout honours exclude and allowedRules', async () => {
  const out = await scout({ config, mcpReader: fakeReader(mcpIssues), sonarClient: noApi, exclude: ['AAA-zzz-0003'] });
  assert.equal(out.issue.key, 'AAA-zzz-0002');
  assert.equal(out.candidates, 2);

  const s1000 = { ...config, allowedRules: ['javascript:S1000'] };
  const other = await scout({ config: s1000, mcpReader: fakeReader(mcpIssues), sonarClient: noApi });
  assert.equal(other.issue.key, 'AAA-zzz-0004');

  const none = await scout({ config: { ...config, allowedRules: ['js:none'] }, mcpReader: fakeReader(mcpIssues), sonarClient: noApi });
  assert.deepEqual(none, { issue: null, source: 'mcp', candidates: 0, skippedPaths: 0, totalChecked: 4 });
});

test('scout skips issues on denied paths and returns skippedPaths', async () => {
  const issuesWithDenied = [
    { key: 'K1', rule: 'javascript:S7773', component: 'proj:test/foo.js', message: 'test dir', status: 'OPEN', textRange: { startLine: 1 } },
    { key: 'K2', rule: 'javascript:S7773', component: 'proj:src/foo.test.js', message: 'test file', status: 'OPEN', textRange: { startLine: 1 } },
    { key: 'K3', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'allowed file', status: 'OPEN', textRange: { startLine: 1 } },
  ];
  const out = await scout({ config, mcpReader: fakeReader(issuesWithDenied), sonarClient: noApi });
  assert.equal(out.skippedPaths, 2);
  assert.equal(out.candidates, 1);
  assert.equal(out.issue.key, 'K3');
});

test('scout falls back to the Sonar API when MCP throws or errors', async () => {
  const apiCalls = [];
  const sonarClient = {
    async searchIssues(args) {
      apiCalls.push(args);
      return [
        { key: 'K2', rule: 'javascript:S7773', file: 'src/z.js', line: 5, message: 'z', hash: 'hz', status: 'OPEN', tags: [] },
        { key: 'K1', rule: 'javascript:S7773', file: 'src/z.js', line: 4, message: 'y', status: 'OPEN', tags: [] },
      ];
    },
  };
  const throwing = { callTool: async () => { throw new Error('down'); } };
  const out = await scout({ config, mcpReader: throwing, sonarClient });
  assert.equal(out.source, 'api');
  assert.equal(out.candidates, 2);
  assert.deepEqual(out.issue, { key: 'K1', rule: 'javascript:S7773', file: 'src/z.js', line: 4, message: 'y' });
  assert.deepEqual(apiCalls, [{ projectKey: 'proj', branch: 'stage' }]);

  assert.equal(out.fallbackReason, 'down');

  const erroring = { callTool: async () => ({ isError: true, content: [{ type: 'text', text: 'nope' }] }) };
  const e = await scout({ config, mcpReader: erroring, sonarClient });
  assert.equal(e.source, 'api');
  assert.equal(e.fallbackReason, 'Sonar MCP error: nope');
  assert.equal((await scout({ config, sonarClient })).fallbackReason, 'no MCP reader');
});

test('scout fallbackReason is redacted and capped at 300 chars, and absent when MCP works', async () => {
  const sonarClient = { searchIssues: async () => [] };
  const long = { callTool: async () => { throw new Error(`bad sekret ${'x'.repeat(500)}`); } };
  const out = await scout({ config, mcpReader: long, sonarClient, token: 'sekret' });
  assert.deepEqual(Object.keys(out).sort(), ['candidates', 'fallbackReason', 'issue', 'skippedPaths', 'source', 'totalChecked']);
  assert.equal(out.fallbackReason.length, 300);
  assert.ok(out.fallbackReason.startsWith('bad *** xxx'));
  const notJson = { callTool: async () => ({ content: [{ type: 'text', text: 'Organization is required' }] }) };
  assert.match((await scout({ config, mcpReader: notJson, sonarClient })).fallbackReason, /not JSON: Organization is required/);
  const ok = await scout({ config, mcpReader: fakeReader(mcpIssues), sonarClient: noApi });
  assert.equal('fallbackReason' in ok, false);
});

test('the MCP reader keeps the server text of an isError result, without the token', async () => {
  const client = {
    async callTool() {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Organization is required (token sekret-token). Please configure SONARQUBE_ORG' }],
      };
    },
  };
  const reader = createSonarMcpReader({ url: 'http://x', token: 'sekret-token', organization: 'org', client });
  await assert.rejects(reader.callTool('search_sonar_issues_in_projects', {}), (err) => {
    assert.equal(err.message,
      'Sonar MCP search_sonar_issues_in_projects failed: Organization is required (token ***). Please configure SONARQUBE_ORG');
    return true;
  });
  const empty = createSonarMcpReader({ token: 't', client: { callTool: async () => ({ isError: true }) } });
  await assert.rejects(empty.callTool('show_rule', {}), /^Error: Sonar MCP show_rule failed: unknown error$/);
});

test('the MCP reader sends SONARQUBE_ORG next to Authorization', async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push(new Headers(init?.headers));
    throw new Error('offline in tests');
  };
  try {
    const reader = createSonarMcpReader({ url: 'http://127.0.0.1:9/mcp', token: 'tok', organization: 'my-org' });
    await assert.rejects(reader.callTool('list_branches', {}));
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(seen.length > 0, 'McpHttpClient should use fetch');
  assert.equal(seen[0].get('authorization'), 'Bearer tok');
  assert.equal(seen[0].get('sonarqube_org'), 'my-org');
});

test('the MCP reader only allows read-only tools and hides the token', async () => {
  assert.ok(Object.isFrozen(SONAR_MCP_READ_ONLY_TOOLS));
  assert.equal(SONAR_MCP_READ_ONLY_TOOLS.length, 6);
  const calls = [];
  const client = {
    async callTool(name, args) {
      calls.push({ name, args });
      if (name === 'show_rule') throw new Error('401 for Bearer sekret-token');
      return { content: [] };
    },
  };
  const reader = createSonarMcpReader({ url: 'http://x', token: 'sekret-token', client });
  await assert.rejects(reader.callTool('change_sonar_issue_status', { key: 'K' }), /^Error: Scout may not call change_sonar_issue_status$/);
  assert.equal(calls.length, 0);
  assert.deepEqual(await reader.callTool('list_branches', { projectKey: 'p' }), { content: [] });
  await assert.rejects(reader.callTool('show_rule', { key: 'r' }), (err) => {
    assert.ok(!err.message.includes('sekret-token'));
    assert.match(err.message, /Sonar MCP show_rule failed: 401 for Bearer \*\*\*/);
    return true;
  });
});

test('the default MCP reader builds an McpHttpClient without connecting', async () => {
  const reader = createSonarMcpReader({ url: 'http://127.0.0.1:9/mcp', token: 't' });
  await assert.rejects(reader.callTool('change_sonar_issue_status', {}), /Scout may not call/);
});

test('scout coverage-aware ordering: tested lines by coverage % first, untested lines last', async () => {
  const issues = [
    { key: 'ISSUE-B1', rule: 'javascript:S7773', component: 'proj:src/b.js', message: 'b1', status: 'OPEN', textRange: { startLine: 5 } },
    { key: 'ISSUE-A1', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a1', status: 'OPEN', textRange: { startLine: 10 } },
    { key: 'ISSUE-A2', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a2', status: 'OPEN', textRange: { startLine: 30 } },
  ];
  const coverageByFile = {
    'src/a.js': { summary: { lineCoveragePercent: 90, coverableLines: 100 }, uncoveredLines: [30] },
    'src/b.js': { summary: { lineCoveragePercent: 70, coverableLines: 100 }, uncoveredLines: [] },
  };
  function fakeCovReader(iss) {
    const calls = [];
    return {
      calls,
      async callTool(name, args) {
        calls.push({ name, args });
        if (name === 'search_sonar_issues_in_projects') {
          return { content: [{ type: 'text', text: JSON.stringify({ issues: iss }) }] };
        }
        if (name === 'get_file_coverage_details') {
          const file = args.key.split(':').slice(1).join(':');
          const cov = coverageByFile[file];
          return { content: [{ type: 'text', text: JSON.stringify(cov) }] };
        }
      },
    };
  }

  const reader = fakeCovReader(issues);
  const out1 = await scout({ config, mcpReader: reader, sonarClient: noApi });
  assert.equal(out1.coverage, 'available');
  assert.equal(out1.issue.key, 'ISSUE-A1');
  assert.equal(out1.untested, undefined);

  // Exclude A1 -> picks B1 (70% tested) before A2 (90% untested)
  const out2 = await scout({ config, mcpReader: fakeCovReader(issues), sonarClient: noApi, exclude: ['ISSUE-A1'] });
  assert.equal(out2.issue.key, 'ISSUE-B1');
  assert.equal(out2.untested, undefined);

  // Exclude A1 and B1 -> picks A2 (untested line 30) and flags untested: true
  const out3 = await scout({ config, mcpReader: fakeCovReader(issues), sonarClient: noApi, exclude: ['ISSUE-A1', 'ISSUE-B1'] });
  assert.equal(out3.issue.key, 'ISSUE-A2');
  assert.equal(out3.untested, true);
});

test('scout coverage caching: calls get_file_coverage_details only once per unique candidate file', async () => {
  const issues = [
    { key: 'ISSUE-A1', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a1', status: 'OPEN', textRange: { startLine: 10 } },
    { key: 'ISSUE-A2', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a2', status: 'OPEN', textRange: { startLine: 20 } },
    { key: 'ISSUE-B1', rule: 'javascript:S7773', component: 'proj:src/b.js', message: 'b1', status: 'OPEN', textRange: { startLine: 5 } },
  ];
  const calls = [];
  const reader = {
    async callTool(name, args) {
      calls.push({ name, args });
      if (name === 'search_sonar_issues_in_projects') {
        return { content: [{ type: 'text', text: JSON.stringify({ issues }) }] };
      }
      if (name === 'get_file_coverage_details') {
        return { content: [{ type: 'text', text: JSON.stringify({ summary: { lineCoveragePercent: 80, coverableLines: 50 }, uncoveredLines: [] }) }] };
      }
    },
  };

  await scout({ config, mcpReader: reader, sonarClient: noApi });
  const covCalls = calls.filter((c) => c.name === 'get_file_coverage_details');
  assert.equal(covCalls.length, 2);
  assert.deepEqual(covCalls.map((c) => c.args.key).sort(), ['proj:src/a.js', 'proj:src/b.js']);
});

test('scout coverage unavailable when MCP returns error or coverableLines 0 everywhere', async () => {
  const issues = [
    { key: 'I1', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'm1', status: 'OPEN', textRange: { startLine: 5 } },
  ];
  const throwingCovReader = {
    async callTool(name) {
      if (name === 'search_sonar_issues_in_projects') {
        return { content: [{ type: 'text', text: JSON.stringify({ issues }) }] };
      }
      throw new Error('coverage endpoint missing');
    },
  };

  const out = await scout({ config, mcpReader: throwingCovReader, sonarClient: noApi });
  assert.equal(out.coverage, 'unavailable');
  assert.equal(out.issue.key, 'I1');
  assert.equal(out.coverageReason, 'coverage endpoint missing');
});
