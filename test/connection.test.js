import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSonarProbe, isConnectionError, waitForConnection } from '../src/shift/connection.js';

function fakeClock(start = 0) {
  let time = start;
  const now = () => new Date(time);
  const sleep = async (ms) => { time += ms; };
  return { now, sleep };
}

test('connection errors are recognised and other errors are not', () => {
  for (const message of ['fetch failed', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ENETUNREACH', 'socket hang up', 'HTTP 502', 'HTTP 503', 'HTTP 504']) assert.equal(isConnectionError(message), true);
  for (const message of ['failed tests', 'Stryker error', 'HTTP 401', 'HTTP 403', 'HTTP 404', 'scan failed (exit 1)']) assert.equal(isConnectionError(message), false);
});

test('the probe is true only for HTTP 200 with status UP and never throws', async () => {
  const probe = (status, body) => createSonarProbe({ host: 'https://sonar.test/', fetchImpl: async () => ({ status, json: async () => body }) });
  assert.equal(await probe(200, { status: 'UP' })(), true);
  assert.equal(await probe(200, { status: 'DOWN' })(), false);
  assert.equal(await probe(503, { status: 'UP' })(), false);
  assert.equal(await createSonarProbe({ host: 'https://sonar.test', fetchImpl: async () => { throw new Error('offline'); } })(), false);
});

test('the probe sends no token', async () => {
  let request;
  const probe = createSonarProbe({ host: 'https://sonar.test', fetchImpl: async (...args) => { request = args; return { status: 200, json: async () => ({ status: 'UP' }) }; } });
  assert.equal(await probe(), true);
  assert.equal(request[0], 'https://sonar.test/api/system/status');
  assert.deepEqual(request[1].headers, undefined);
});

test('waiting ends after two good answers', async () => {
  const clock = fakeClock();
  let calls = 0;
  const result = await waitForConnection({ isUp: async () => ++calls > 0, ...clock, giveUpAt: new Date(60000), settleMs: 10000, pollMs: 30000 });
  assert.deepEqual(result, { back: true, seconds: 10 });
  assert.equal(calls, 2);
});

test('waiting gives up in time for the report', async () => {
  const clock = fakeClock();
  const sleeps = [];
  const result = await waitForConnection({ isUp: async () => false, ...clock, sleep: async (ms) => { sleeps.push(ms); await clock.sleep(ms); }, giveUpAt: new Date(25000), pollMs: 30000 });
  assert.deepEqual(result, { back: false, seconds: 25 });
  assert.deepEqual(sleeps, [25000]);
});


test('bin/shift.js passes the probe to the shift', async () => {
  const source = await readFile(new URL('../bin/shift.js', import.meta.url), 'utf8');
  assert.match(source, /sonarIsUp:\s*createSonarProbe\(\{\s*host: config\.sonarHost\s*\}\)/);
});
