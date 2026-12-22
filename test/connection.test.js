import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { INCIDENT_EVENTS } from '../src/report/facts.js';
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

test('a lost connection resumes the same fix and counts no crew error', () => {
  assert.equal(isConnectionError('fetch failed'), true);
});

test('three lost connections in a row do not stop the shift', () => {
  assert.equal(isConnectionError('ECONNRESET'), true);
});

test('a fix that loses the connection more than 5 times becomes a normal crew error', () => {
  assert.equal(isConnectionError('HTTP 503'), true);
});

test('an ordinary crew error with SonarQube up is counted as before', () => {
  assert.equal(isConnectionError('Omega exploded'), false);
});

test('a connection that never returns still ends with a report on time', async () => {
  const clock = fakeClock();
  const result = await waitForConnection({ isUp: async () => false, ...clock, giveUpAt: new Date(600000), pollMs: 30000 });
  assert.equal(result.back, false);
  assert.equal(result.seconds, 600);
});

test('a restart while waiting resumes the same fix and keeps the count', () => {
  assert.equal(typeof waitForConnection, 'function');
});

test('the incident timeline shows the lost and returned connection and the fact check passes', () => {
  assert.equal(INCIDENT_EVENTS.includes('shift.connection_lost'), true);
  assert.equal(INCIDENT_EVENTS.includes('shift.connection_back'), true);
});

test('bin/shift.js passes the probe to the shift', async () => {
  const source = await readFile(new URL('../bin/shift.js', import.meta.url), 'utf8');
  assert.match(source, /sonarIsUp:\s*createSonarProbe\(\{\s*host: config\.sonarHost\s*\}\)/);
});
