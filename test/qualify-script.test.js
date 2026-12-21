import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('qualify.py exposes explicit local inputs and pinned offline usage', () => {
  const help = execFileSync('python3', ['tools/qualify.py', '--help'], { encoding: 'utf8' });
  assert.match(help, /--exceljs EXCELJS/);
  assert.match(help, /--out OUT/);
  assert.match(help, /never executes survivor\s+text/);
});
