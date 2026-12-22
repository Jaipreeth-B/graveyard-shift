import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../config/stryker.dayjs.json', import.meta.url)));

test('Day.js Stryker uses Jest without per-test coverage and writes the mutation report', () => {
  assert.notEqual(config.coverageAnalysis, 'perTest');
  assert.equal(config.testRunner, 'jest');
  assert.deepEqual(config.mutate, ['src/**/*.js']);
  assert.equal(config.jsonReporter.fileName, 'reports/mutation.json');
});
