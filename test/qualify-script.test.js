import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('qualify.py exposes explicit local inputs and pinned offline usage', () => {
  const help = execFileSync('python3', ['tools/qualify.py', '--help'], { encoding: 'utf8' });
  assert.match(help, /--exceljs EXCELJS/);
  assert.match(help, /--out OUT/);
  assert.match(help, /never executes survivor\s+text/);
});

test('OpenType qualifier documents baseline-first CPAL behavior and accounting', () => {
  const source = readFileSync('tools/qualify-opentype.js', 'utf8');
  assert.match(source, /Runs an unmodified baseline first/);
  assert.match(source, /historicalHeldRecords/);
  assert.match(source, /repeatedHistoricalOccurrences/);
  assert.match(source, /injected CPAL behavioral assertions/);
  assert.match(source, /SURVIVOR_FAULT/);
  assert.match(source, /nativeMissesFault/);
  assert.match(source, /addedContractCatchesFault/);
  assert.match(source, /hsla\(120, 100%, 50%, 25%\)/);
  assert.match(source, /enclosing-function/);
  assert.match(source, /wider mutants cannot satisfy direct evidence/);
});
