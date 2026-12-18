import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSonarClient } from '../src/sonar/client.js';

const TOKEN = 'squ_secret_token_123';
const HOST = 'https://sonar.example';

function fakeFetch(responses) {
  const calls = [];
  const queue = [...responses];
  const impl = async (url, init) => {
    calls.push({ url: new URL(url), method: init.method, headers: init.headers, body: init.body });
    const next = queue.shift() ?? { status: 200, body: {} };
    const status = next.status ?? 200;
    const text = typeof next.body === 'string' ? next.body : JSON.stringify(next.body ?? {});
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  };
  return { impl, calls };
}

function client(responses) {
  const f = fakeFetch(responses);
  return { c: createSonarClient({ host: `${HOST}/`, token: TOKEN, fetchImpl: f.impl }), calls: f.calls };
}

test('searchIssues follows paging and maps issues', async () => {
  const issue = (n) => ({
    key: `K${n}`, rule: 'js:S1', component: 'proj:src/lib/a:b.js', line: n,
    message: 'm', hash: 'h', status: 'OPEN', tags: ['t'],
  });
  const { c, calls } = client([
    { body: { paging: { total: 3 }, issues: [issue(1), issue(2)] } },
    { body: { paging: { total: 3 }, issues: [{ ...issue(3), tags: undefined }] } },
  ]);
  const out = await c.searchIssues({ projectKey: 'proj', branch: 'b', rules: ['js:S1', 'js:S2'], statuses: 'OPEN' });
  assert.equal(calls.length, 2);
  assert.equal(out.length, 3);
  assert.deepEqual(out[0], {
    key: 'K1', rule: 'js:S1', file: 'src/lib/a:b.js', line: 1, message: 'm', hash: 'h', status: 'OPEN', tags: ['t'],
  });
  assert.deepEqual(out[2].tags, []);
  const u = calls[0].url;
  assert.equal(u.origin + u.pathname, `${HOST}/api/issues/search`);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(u.searchParams.get('componentKeys'), 'proj');
  assert.equal(u.searchParams.get('branch'), 'b');
  assert.equal(u.searchParams.get('rules'), 'js:S1,js:S2');
  assert.equal(u.searchParams.get('resolved'), 'false');
  assert.equal(u.searchParams.get('ps'), '500');
  assert.equal(u.searchParams.get('p'), '1');
  assert.equal(u.searchParams.has('pullRequest'), false);
  assert.equal(calls[1].url.searchParams.get('p'), '2');
});

test('searchIssues stops after 20 pages', async () => {
  const pages = Array.from({ length: 25 }, (_, i) => ({
    body: { paging: { total: 99999 }, issues: [{ key: `K${i}`, component: 'p:f.js' }] },
  }));
  const { c, calls } = client(pages);
  const out = await c.searchIssues({ projectKey: 'p' });
  assert.equal(calls.length, 20);
  assert.equal(out.length, 20);
});

test('getIssue reads one issue on the branch, then without a branch', async () => {
  const found = { key: 'K1', status: 'CLOSED', resolution: 'FIXED', tags: ['graveyard-shift-fixed'] };
  let { c, calls } = client([{ body: { issues: [found] } }]);
  assert.deepEqual(await c.getIssue('K1', 'night-shift/staging'), found);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, '/api/issues/search');
  assert.equal(calls[0].url.searchParams.get('issues'), 'K1');
  assert.equal(calls[0].url.searchParams.get('branch'), 'night-shift/staging');
  assert.equal(calls[0].url.searchParams.get('resolved'), null);

  ({ c, calls } = client([{ body: { issues: [] } }, { body: { issues: [{ key: 'K1', status: 'OPEN' }] } }]));
  assert.deepEqual(await c.getIssue('K1', 'b'), { key: 'K1', status: 'OPEN', resolution: undefined, tags: [] });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url.searchParams.get('branch'), null);

  ({ c, calls } = client([{ body: {} }]));
  assert.equal(await c.getIssue('K9'), null);
  assert.equal(calls.length, 1);
});

test('addComment and setTags POST form bodies', async () => {
  const { c, calls } = client([{ body: {} }, { body: {} }, { body: '' }]);
  await c.addComment('K1', 'hello & bye');
  await c.setTags('K1', ['a', 'b']);
  await c.setTags('K2', []);
  for (const call of calls) {
    assert.equal(call.method, 'POST');
    assert.equal(call.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(call.headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.ok(call.body instanceof URLSearchParams);
    assert.equal(call.url.search, '');
  }
  assert.equal(calls[0].url.pathname, '/api/issues/add_comment');
  assert.deepEqual(Object.fromEntries(calls[0].body), { issue: 'K1', text: 'hello & bye' });
  assert.equal(calls[1].url.pathname, '/api/issues/set_tags');
  assert.deepEqual(Object.fromEntries(calls[1].body), { issue: 'K1', tags: 'a,b' });
  assert.deepEqual(Object.fromEntries(calls[2].body), { issue: 'K2', tags: '' });
});

test('getCeTask and waitForCeTask poll until done', async () => {
  const { c, calls } = client([
    { body: { task: { id: 'T', status: 'PENDING' } } },
    { body: { task: { id: 'T', status: 'IN_PROGRESS' } } },
    { body: { task: { id: 'T', status: 'SUCCESS', analysisId: 'A' } } },
  ]);
  const sleeps = [];
  const task = await c.waitForCeTask('T', { intervalMs: 10, sleep: async (ms) => sleeps.push(ms) });
  assert.equal(task.status, 'SUCCESS');
  assert.deepEqual(sleeps, [10, 10]);
  assert.equal(calls[0].url.pathname, '/api/ce/task');
  assert.equal(calls[0].url.searchParams.get('id'), 'T');
});

test('waitForCeTask throws on timeout', async () => {
  const pending = { body: { task: { status: 'PENDING' } } };
  const { c } = client(Array(10).fill(pending));
  await assert.rejects(
    c.waitForCeTask('T', { intervalMs: 10, timeoutMs: 25, sleep: async () => {} }),
    /did not finish within 25 ms/,
  );
});

test('qualityGate returns status and failed conditions', async () => {
  const { c, calls } = client([{
    body: {
      projectStatus: {
        status: 'ERROR',
        conditions: [
          { status: 'OK', metricKey: 'coverage', actualValue: '90' },
          { status: 'ERROR', metricKey: 'new_bugs', actualValue: '2' },
        ],
      },
    },
  }]);
  const gate = await c.qualityGate({ projectKey: 'p', pullRequest: '7' });
  assert.deepEqual(gate, { status: 'ERROR', failedConditions: ['new_bugs=2'] });
  assert.equal(calls[0].url.pathname, '/api/qualitygates/project_status');
  assert.equal(calls[0].url.searchParams.get('projectKey'), 'p');
  assert.equal(calls[0].url.searchParams.get('pullRequest'), '7');
});

test('deleteBranch POSTs project and branch', async () => {
  const { c, calls } = client([{ status: 204, body: '' }]);
  await c.deleteBranch({ projectKey: 'p', branch: 'night-shift/x' });
  assert.equal(calls[0].url.pathname, '/api/project_branches/delete');
  assert.deepEqual(Object.fromEntries(calls[0].body), { project: 'p', branch: 'night-shift/x' });
});

test('host trailing slashes are stripped and the token is masked everywhere', async () => {
  const f = fakeFetch([{ status: 401, body: `${TOKEN}${TOKEN} bad ${TOKEN}` }]);
  const c = createSonarClient({ host: `${HOST}///`, token: TOKEN, fetchImpl: f.impl });
  const err = await c.searchIssues({ projectKey: 'p' }).catch((e) => e);
  assert.equal(f.calls[0].url.origin + f.calls[0].url.pathname, `${HOST}/api/issues/search`);
  assert.match(err.message, /HTTP 401: \*\*\*\*\*\* bad \*\*\*$/);
  const f2 = fakeFetch([{ body: { paging: { total: 0 }, issues: [] } }]);
  await createSonarClient({ host: 'https://h/x/', token: TOKEN, fetchImpl: f2.impl }).searchIssues({ projectKey: 'p' });
  assert.equal(f2.calls[0].url.pathname, '/x/api/issues/search');
});

test('HTTP errors never leak the token or query string', async () => {
  const longBody = `oops ${TOKEN} ` + 'x'.repeat(500);
  const { c } = client([{ status: 500, body: longBody }]);
  const err = await c.searchIssues({ projectKey: 'p', branch: 'secret-branch' }).catch((e) => e);
  assert.ok(err instanceof Error);
  assert.ok(!err.message.includes(TOKEN));
  assert.ok(!err.message.includes('secret-branch'));
  assert.match(err.message, /GET \/api\/issues\/search failed: HTTP 500/);
  assert.ok(err.message.length < 300);
});
