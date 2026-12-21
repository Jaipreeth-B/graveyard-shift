#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crossFixComparison, receiptForExperiment } from '../src/offline/evidence.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEFAULT_FACTS = join(ROOT, 'runs/2026-12-19T1623-shift/report-facts.json');
const DEFAULT_SHAS = ['481b5e665eeca3c7f3053246e59604fd6e914d50', '936d918f3cb37a710b48994c7ea478dd1d94d1ab'];
const TEST_ARGS = ['node_modules/.bin/mocha', '--recursive', '--ignore', 'test/dist.spec.mjs'];
const BEHAVIOR_TEST = 'test/offline-cpal-behavior.spec.mjs';

function args(argv) {
  const out = { repo: `${process.env.HOME ?? ''}/ns-work/opentype.js`, facts: DEFAULT_FACTS, out: null, shas: [], mutate: true, all: false };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') return { help: true };
    if (key === '--repo' || key === '--facts' || key === '--out') out[key.slice(2)] = argv[++i];
    else if (key === '--sha') out.shas.push(argv[++i]);
    else if (key === '--all-candidates') out.all = true;
    else if (key === '--no-mutation') out.mutate = false;
  }
  return out;
}

function run(cwd, command, commandArgs) {
  const result = spawnSync(command, commandArgs, { cwd, encoding: 'utf8' });
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function passing(output) {
  const match = output.match(/(\d+)\s+passing/);
  return match ? Number(match[1]) : null;
}

function mutationSummary(text) {
  try {
    const report = JSON.parse(text);
    const mutants = Object.values(report.files ?? {}).flatMap((file) => file.mutants ?? []);
    const killed = mutants.filter((m) => m.status === 'Killed' || m.status === 'Timeout').length;
    const survived = mutants.filter((m) => m.status === 'Survived').length;
    const noCoverage = mutants.filter((m) => m.status === 'NoCoverage').length;
    const total = killed + survived + noCoverage;
    return { killed, survived, noCoverage, total, score: total ? killed / total : null };
  } catch (error) {
    return { status: 'unknown', error: String(error?.message ?? error) };
  }
}

function factCandidates(file) {
  if (!existsSync(file)) return [];
  const facts = JSON.parse(readFileSync(file, 'utf8')).facts ?? {};
  return (facts.fixes ?? []).filter((fix) => fix.target === 'opentype.js' && fix.issue?.file === 'src/tables/cpal.mjs');
}

function verifySha(repo, sha) {
  return run(repo, 'git', ['cat-file', '-e', `${sha}^{commit}`]).code === 0;
}

function copyDeps(source, destination) {
  const deps = join(source, 'node_modules');
  if (existsSync(deps)) cpSync(deps, join(destination, 'node_modules'), { recursive: true, dereference: true });
}

function behaviorTestSource() {
  return `import assert from 'node:assert/strict';
import { getPaletteColor, parseColor, formatColor } from '../src/tables/cpal.mjs';

// Independent CPAL contract: raw CPAL is BGRA, while public CSS output is RGBA.
assert.equal(parseColor('#12345678', 'cpal'), 0x56341278);
assert.equal(parseColor('rgba(18, 52, 86, 0.5)', 'cpal'), 0x5634127f);
assert.equal(formatColor(0x56341278, 'hexa'), '#12345678');
assert.equal(formatColor(0x56341278, 'rgba'), 'rgba(18, 52, 86, 0.471)');
assert.deepEqual(formatColor(0x56341278, 'bgra'), { b: 0x56, g: 0x34, r: 0x12, a: 0x78 / 255 });
const font = { tables: { cpal: { colorRecordIndices: [0], numPaletteEntries: 1, colorRecords: [0x56341278] } } };
assert.equal(getPaletteColor(font, 0), '#12345678');
assert.deepEqual(getPaletteColor(font, 0, 0, 'bgra'), { b: 0x56, g: 0x34, r: 0x12, a: 0x78 / 255 });
assert.equal(getPaletteColor(font, 0xffff), 'currentColor');
`;
}

function qualifyOne(source, sha, line, mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'opentype-qualification-'));
  try {
    const clone = run(tmpdir(), 'git', ['clone', '--quiet', '--no-hardlinks', '--local', source, dir]);
    if (clone.code !== 0) throw new Error(`clone failed: ${clone.stderr.trim()}`);
    copyDeps(source, dir);
    mkdirSync(join(dir, 'config'), { recursive: true });
    mkdirSync(join(dir, 'test'), { recursive: true });
    writeFileSync(join(dir, BEHAVIOR_TEST), behaviorTestSource());
    writeFileSync(join(dir, 'config', 'offline-stryker.json'), JSON.stringify({ testRunner: 'mocha', mochaOptions: { spec: ['test/**/*.spec.mjs'], ignore: ['test/dist.spec.mjs'] }, coverageAnalysis: 'perTest', reporters: ['clear-text', 'json'], jsonReporter: { fileName: 'reports/mutation.json' }, concurrency: 1 }, null, 2));
    const checkout = run(dir, 'git', ['checkout', '--quiet', '--detach', sha]);
    if (checkout.code !== 0) throw new Error(`checkout failed: ${checkout.stderr.trim()}`);
    const tests = run(dir, 'node', TEST_ARGS);
    const result = { sha, line, provenance: 'actual commit SHA', status: tests.code === 0 ? 'measured' : 'test-failed', tests: { exitCode: tests.code, passing: passing(`${tests.stdout}\n${tests.stderr}`) }, mutation: null, unknowns: [] };
    if (mutate && tests.code === 0) {
      const report = join(dir, 'reports', 'mutation.json');
      mkdirSync(join(dir, 'reports'), { recursive: true });
      const mutation = run(dir, 'node_modules/.bin/stryker', ['run', 'config/offline-stryker.json', '--mutate', `src/tables/cpal.mjs:${line}-${line}`, '--concurrency', '1']);
      result.mutation = existsSync(report) ? mutationSummary(readFileSync(report, 'utf8')) : { status: 'unknown', exitCode: mutation.code, diagnostic: (mutation.stderr || mutation.stdout).slice(-1000) };
      if (result.mutation.status === 'unknown') result.unknowns.push('Stryker did not produce a readable report');
      else if (result.mutation.total === 0) result.unknowns.push('no applicable Stryker mutant at the recorded candidate line');
    } else if (mutate) result.unknowns.push('mutation not run because behavioral tests failed');
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const options = args(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node tools/qualify-opentype.js [--repo DIR] [--facts FILE] [--sha SHA] [--all-candidates] [--no-mutation] [--out FILE]');
    console.log('Runs an unmodified baseline first, then isolated candidate SHAs with injected CPAL behavioral assertions and optional focused Stryker.');
    return;
  }
  const source = resolve(options.repo);
  if (!existsSync(source)) throw new Error(`OpenType checkout not found: ${source}`);
  const facts = factCandidates(options.facts);
  const bySha = new Map(facts.map((fix) => [fix.commit, fix]));
  const historicalHeld = facts.filter((fix) => fix.outcome === 'refused' && fix.failedAt === 'mutation');
  const requested = options.all ? facts.map((fix) => fix.commit) : (options.shas.length ? options.shas : (facts.length ? facts.map((fix) => fix.commit) : DEFAULT_SHAS));
  const uniqueRequested = [...new Set(requested)];
  const available = uniqueRequested.filter((sha) => verifySha(source, sha));
  const unknownShas = uniqueRequested.filter((sha) => !verifySha(source, sha));
  const baseline = available.length ? run(source, 'git', ['rev-parse', `${available[0]}^`]).stdout.trim() : null;
  if (!baseline) throw new Error('No candidate parent is available to establish an unmodified baseline');
  const baselineResult = qualifyOne(source, baseline, null, false);
  if (baselineResult.status !== 'measured') throw new Error(`Unmodified baseline failed behavioral tests: ${JSON.stringify(baselineResult)}`);
  const results = available.map((sha) => qualifyOne(source, sha, bySha.get(sha)?.issue?.line ?? null, options.mutate));
  const receipt = receiptForExperiment({
    command: `node tools/qualify-opentype.js ${process.argv.slice(2).join(' ')}`,
    source,
    baseline: { ...baselineResult, provenance: 'actual parent SHA of first candidate; run before candidates' },
    candidates: results,
    accounting: {
      historicalHeldRecords: historicalHeld.length,
      recurring135MutantHeldRecords: historicalHeld.filter((fix) => fix.mutation?.total === 135).length,
      additionalHeldRecords: historicalHeld.filter((fix) => fix.mutation?.total !== 135).length,
      historicalHeldSHAs: historicalHeld.map((fix) => fix.commit),
      distinctCandidateSHAs: uniqueRequested.length,
      distinctAvailableCandidateSHAs: available.length,
      repeatedHistoricalOccurrences: historicalHeld.length - new Set(historicalHeld.map((fix) => fix.commit)).size,
      executionMode: available.length ? 'candidate SHAs qualified' : 'recorded survivor mutations would be deduplicated; no candidate SHA available',
    },
    crossFix: crossFixComparison(results),
    unknowns: unknownShas.map((sha) => ({ sha, reason: 'not present in local checkout' })),
    reconstructed: true,
    reconstructionNote: 'isolated local replay of actual commit SHAs with injected CPAL behavioral assertions; not the historical runner receipt; historical verdicts remain unchanged',
  });
  const output = JSON.stringify(receipt, null, 2);
  if (options.out) writeFileSync(resolve(options.out), `${output}\n`); else console.log(output);
}

main();
