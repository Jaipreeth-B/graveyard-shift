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

function fakeReader(issues) {
  const calls = [];
  return {
    calls,
    async callTool(name, args) {
      calls.push({ name, args });
      return { content: [{ type: 'text', text: JSON.stringify({ issues }) }] };
    },
  };
}

const noApi = { searchIssues: async () => assert.fail('API must not be called') };

test('scout picks the first allowed open issue from MCP', async () => {
  const reader = fakeReader(mcpIssues);
  const out = await scout({ config, mcpReader: reader, sonarClient: noApi });
  assert.deepEqual(reader.calls, [{
    name: 'search_sonar_issues_in_projects',
    args: { projectKeys: ['proj'], branch: 'stage', pageSize: 500 },
  }]);
  assert.equal(out.source, 'mcp');
  assert.equal(out.candidates, 3);
  assert.deepEqual(out.issue, {
    key: 'AAA-zzz-0003', rule: 'javascript:S7773', file: 'src/a.js', line: 2, message: 'a2', hash: 'h3',
  });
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
