import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('tonight defaults to a non-starting pinned preflight', () => {
  const output = execFileSync('bash', ['scripts/tonight.sh', '--shift-id', 'test-shift', '--adaptive-scout'], { encoding: 'utf8' });
  assert.match(output, /preflight only/);
  assert.match(output, /provider=openai-codex/);
  assert.match(output, /model=gpt-5\.6-luna/);
  assert.match(output, /adaptive-scout=1/);
});

test('tonight normalizes space and equals argument forms without starting', () => {
  for (const args of [
    ['--shift-id', 'space-shift', '--hours', '1.5', '--max-fixes', '2', '--drill', 'quick'],
    ['--shift-id=equals-shift', '--hours=1.5', '--max-fixes=2', '--drill=quick'],
  ]) {
    const output = execFileSync('bash', ['scripts/tonight.sh', ...args], { encoding: 'utf8' });
    assert.match(output, /preflight only/);
    assert.match(output, /adaptive-scout=1/);
  }
});

test('night shift source forwards adaptive scout and generates a dashboard on completion', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile('bin/night-shift.js', 'utf8');
  assert.match(source, /generateDashboard/);
  const args = await readFile('src/shift/args.js', 'utf8');
  assert.match(args, /options\.adaptiveScout/);
});
