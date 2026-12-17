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
  assert.deepEqual(none, { issue: null, source: 'mcp', candidates: 0 });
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

  const erroring = { callTool: async () => ({ isError: true, content: [{ type: 'text', text: 'nope' }] }) };
  assert.equal((await scout({ config, mcpReader: erroring, sonarClient })).source, 'api');
  assert.equal((await scout({ config, sonarClient })).source, 'api');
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
