#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crossFixComparison, mutationIdentity, receiptForExperiment, sharedQualifiedTests } from '../src/offline/evidence.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEFAULT_FACTS = join(ROOT, 'runs/2026-12-19T1623-shift/report-facts.json');
const DEFAULT_SHAS = ['481b5e665eeca3c7f3053246e59604fd6e914d50', '936d918f3cb37a710b48994c7ea478dd1d94d1ab'];
const BEHAVIOR_TEST = 'test/offline-cpal-behavior.spec.mjs';
const NATIVE_TEST_ARGS = ['node_modules/.bin/mocha', '--recursive', '--ignore', 'test/dist.spec.mjs', '--ignore', BEHAVIOR_TEST];
const TEST_ARGS = ['node_modules/.bin/mocha', '--recursive', '--ignore', 'test/dist.spec.mjs'];
const ADDED_TEST_ARGS = ['node_modules/.bin/mocha', BEHAVIOR_TEST];
const SURVIVOR_SHAS = new Set(['1cca9bdbe75872d618d00ad591d303bb28cc5286', '61418db539c287f7a4a83ca6dce87310ad47e86f']);
const SURVIVOR_SOURCE = 'src/tables/cpal.mjs';
const SURVIVOR_EXPRESSION = /((?:Number\.)?parseFloat\(matches\[5\]\)\s*)\/\s*(\(matches\[6\]\s*\?\s*100\s*:\s*1\))/;
// SURVIVOR_FAULT is the exact division-to-multiplication replacement generated per candidate below.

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

function mutationSummary(text, command = {}) {
  try {
    const report = JSON.parse(text);
    const mutants = Object.entries(report.files ?? {}).flatMap(([file, value]) => (value.mutants ?? []).map((mutant) => ({ file, ...mutant })));
    const killed = mutants.filter((m) => m.status === 'Killed').length;
    const timeouts = mutants.filter((m) => m.status === 'Timeout').length;
    const survived = mutants.filter((m) => m.status === 'Survived').length;
    const noCoverage = mutants.filter((m) => m.status === 'NoCoverage').length;
    const total = killed + timeouts + survived + noCoverage;
    return { status: 'measured', killed, timeouts, survived, noCoverage, total, score: total ? (killed + timeouts) / total : null, rawMutants: mutants.map(mutationIdentity), commandFailure: command.code !== 0 ? { exitCode: command.code, stderr: command.stderr?.slice(-1000) } : null, zeroMutants: total === 0 };
  } catch (error) {
    return { status: 'unknown', error: String(error?.message ?? error), commandFailure: { exitCode: command.code, stderr: command.stderr?.slice(-1000) } };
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

function candidateParent(repo, sha) {
  const result = run(repo, 'git', ['rev-parse', `${sha}^`]);
  return result.code === 0 ? result.stdout.trim() : null;
}

function changedRanges(repo, parent, candidate, file) {
  if (!parent || !candidate || !file) return [];
  const result = run(repo, 'git', ['diff', '--unified=0', parent, candidate, '--', file]);
  if (result.code !== 0) return [];
  return [...result.stdout.matchAll(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,(\d+))?/gm)]
    .map((match) => [Number(match[1]), Number(match[1]) + Math.max(1, Number(match[2] ?? 1)) - 1]);
}

function copyDeps(source, destination) {
  const deps = join(source, 'node_modules');
  if (existsSync(deps)) cpSync(deps, join(destination, 'node_modules'), { recursive: true, dereference: true });
}

function behaviorTestSource() {
  return `import assert from 'node:assert/strict';
import { getPaletteColor, parseColor, formatColor } from '../src/tables/cpal.mjs';

describe('independent CPAL color contract', () => {
  it('decodes raw BGRA and formats public RGBA output', () => {
    assert.equal(parseColor('#12345678', 'cpal'), 0x56341278);
    assert.equal(parseColor('rgba(18, 52, 86, 0.5)', 'cpal'), 0x5634127f);
    assert.equal(formatColor(0x56341278, 'hexa'), '#12345678');
    assert.equal(formatColor(0x56341278, 'rgba'), 'rgba(18, 52, 86, 0.471)');
    assert.deepEqual(formatColor(0x56341278, 'bgra'), { b: 0x56, g: 0x34, r: 0x12, a: 0x78 / 255 });
  });

  it('parses a fractional HSLA alpha percentage independently', () => {
    assert.equal(parseColor('hsla(0, 100%, 50%, 50%)', 'cpal'), 0x0000ff7f);
  });

  it('parses a non-half HSLA alpha percentage independently', () => {
    assert.equal(parseColor('hsla(120, 100%, 50%, 25%)', 'cpal'), 0x00ff003f);
  });

  it('parses a near-full HSLA alpha percentage independently', () => {
    assert.equal(parseColor('hsla(240, 100%, 50%, 80%)', 'cpal'), 0xff0000cc);
  });

  it('looks up palette colors and currentColor independently', () => {
    const font = { tables: { cpal: { colorRecordIndices: [0], numPaletteEntries: 1, colorRecords: [0x56341278] } } };
    assert.equal(getPaletteColor(font, 0), '#12345678');
    assert.deepEqual(getPaletteColor(font, 0, 0, 'bgra'), { b: 0x56, g: 0x34, r: 0x12, a: 0x78 / 255 });
    assert.equal(getPaletteColor(font, 0xffff), 'currentColor');
  });
});
`;
}

function runResult(cwd, command, commandArgs) {
  const result = run(cwd, command, commandArgs);
  return { command: [command, ...commandArgs].join(' '), exitCode: result.code, passing: passing(`${result.stdout}\n${result.stderr}`), stdout: result.stdout, stderr: result.stderr };
}

function functionRanges(source) {
  const ranges = [];
  for (const match of source.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g)) {
    let depth = 0;
    let end = match.index;
    for (let i = match.index + match[0].length - 1; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}' && --depth === 0) { end = i; break; }
    }
    ranges.push({ name: match[1], start: source.slice(0, match.index).split('\n').length, end: source.slice(0, end + 1).split('\n').length });
  }
  return ranges;
}

function enclosingFunctionRange(file, line) {
  if (!line || !existsSync(file)) return null;
  const ranges = functionRanges(readFileSync(file, 'utf8'));
  return ranges.filter((range) => range.start <= line && line <= range.end).sort((a, b) => (b.end - b.start) - (a.end - a.start))[0] ?? null;
}

function runMutation(dir, range) {
  const report = join(dir, 'reports', 'mutation.json');
  mkdirSync(join(dir, 'reports'), { recursive: true });
  const [start, end] = range;
  const command = run(dir, 'node_modules/.bin/stryker', ['run', 'config/offline-stryker.json', '--mutate', `src/tables/cpal.mjs:${start}-${end}`, '--concurrency', '1']);
  return existsSync(report)
    ? mutationSummary(readFileSync(report, 'utf8'), command)
    : { status: 'unknown', exitCode: command.code, commandFailure: { exitCode: command.code, stderr: (command.stderr || command.stdout).slice(-1000) }, diagnostic: (command.stderr || command.stdout).slice(-1000) };
}

function survivorExperiment(source, sha) {
  if (!SURVIVOR_SHAS.has(sha)) return null;
  const copies = {};
  for (const label of ['correct', 'faulty']) {
    const dir = mkdtempSync(join(tmpdir(), `opentype-cpal-${label}-`));
    copies[label] = { dir };
    const clone = run(tmpdir(), 'git', ['clone', '--quiet', '--no-hardlinks', '--local', source, dir]);
    if (clone.code !== 0) throw new Error(`survivor clone failed: ${clone.stderr.trim()}`);
    copyDeps(source, dir);
    const checkout = run(dir, 'git', ['checkout', '--quiet', '--detach', sha]);
    if (checkout.code !== 0) throw new Error(`survivor checkout failed: ${checkout.stderr.trim()}`);
    mkdirSync(join(dir, 'test'), { recursive: true });
    writeFileSync(join(dir, BEHAVIOR_TEST), behaviorTestSource());
    const file = join(dir, SURVIVOR_SOURCE);
    const original = readFileSync(file, 'utf8');
    const match = original.match(SURVIVOR_EXPRESSION);
    if (!match) throw new Error('recorded survivor alpha expression is absent from candidate source');
    const correctExpression = match[0];
    const faultyExpression = `${match[1]}* ${match[2]}`;
    copies[label].correctExpression = correctExpression;
    copies[label].faultyExpression = faultyExpression;
    writeFileSync(file, original.replace(correctExpression, label === 'correct' ? correctExpression : faultyExpression));
    copies[label].native = runResult(dir, 'node', NATIVE_TEST_ARGS);
    copies[label].added = runResult(dir, 'node', ADDED_TEST_ARGS);
    copies[label].combined = runResult(dir, 'node', TEST_ARGS);
  }
  for (const { dir } of Object.values(copies)) rmSync(dir, { recursive: true, force: true });
  return {
    kind: 'deterministic-historical-survivor-replay', source: SURVIVOR_SOURCE, sha,
    replacement: copies.faulty.faultyExpression, correctExpression: copies.correct.correctExpression, assertionCases: ['hsla(..., 50%)', 'hsla(..., 25%)', 'hsla(..., 80%)'],
    nativeMissesFault: copies.correct.native.exitCode === 0 && copies.faulty.native.exitCode === 0,
    addedContractCatchesFault: copies.correct.added.exitCode === 0 && copies.faulty.added.exitCode !== 0,
    runs: copies,
    limitations: ['This deterministic replay is not a Stryker report.', 'The exact historical mutation is classified as behaviorally non-equivalent, not as a new historical gate result.'],
  };
}

function qualifyOne(source, sha, line, mutate, ranges = []) {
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
    const native = runResult(dir, 'node', NATIVE_TEST_ARGS);
    const added = runResult(dir, 'node', ADDED_TEST_ARGS);
    const tests = runResult(dir, 'node', TEST_ARGS);
    const result = { sha, line, ranges, provenance: 'actual commit SHA', status: tests.exitCode === 0 ? 'measured' : 'test-failed', tests, nativeTests: native, addedBehaviorTests: added, mutation: null, unknowns: [] };
    if (mutate && tests.exitCode === 0) {
      const directRange = ranges[0] ?? [line, line];
      result.mutation = runMutation(dir, directRange);
      result.mutationEvidence = { filter: 'Stryker location containment; a mutant must be wholly within the requested line range', direct: { range: directRange, result: result.mutation }, wider: null, acceptance: 'direct-only' };
      if (result.mutation.status === 'unknown') result.unknowns.push('Stryker did not produce a readable direct report');
      else if (result.mutation.total === 0) {
        result.zeroDirectMutants = true;
        result.unknowns.push('no applicable Stryker mutant at the recorded candidate line (Stryker location containment); wider result is diagnostic only');
        const functionRange = enclosingFunctionRange(join(dir, SURVIVOR_SOURCE), line);
        if (functionRange) {
          const widerRange = [functionRange.start, functionRange.end];
          const wider = runMutation(dir, widerRange);
          result.mutationEvidence.wider = {
            strategy: 'enclosing-function',
            function: functionRange.name,
            range: widerRange,
            result: wider,
            acceptance: 'diagnostic-only; wider mutants cannot satisfy direct evidence'
          };
        } else {
          result.mutationEvidence.wider = { strategy: 'enclosing-function', result: null, acceptance: 'diagnostic-only; enclosing CPAL function not found' };
          result.unknowns.push('could not locate the enclosing CPAL function for wider mutation fallback');
        }
      }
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
  const parents = new Map(available.map((sha) => [sha, candidateParent(source, sha)]));
  if ([...parents.values()].some((parent) => !parent)) throw new Error('A candidate has no readable parent baseline');
  const baselineResults = new Map();
  for (const parent of new Set(parents.values())) {
    const result = qualifyOne(source, parent, null, false);
    if (result.status !== 'measured') throw new Error(`Unmodified baseline failed behavioral tests: ${JSON.stringify(result)}`);
    baselineResults.set(parent, result);
  }
  const results = available.map((sha) => {
    const fix = bySha.get(sha);
    const ranges = changedRanges(source, parents.get(sha), sha, fix?.issue?.file ?? 'src/tables/cpal.mjs');
    const line = ranges[0]?.[0] ?? fix?.issue?.line ?? null;
    const baseline = baselineResults.get(parents.get(sha));
    const candidate = qualifyOne(source, sha, line, options.mutate, ranges);
    candidate.survivorExperiment = survivorExperiment(source, sha);
    return { ...candidate, parent: parents.get(sha), baseline, testDelta: { baselinePassing: baseline.tests.passing, candidatePassing: candidate.tests.passing, passing: candidate.tests.passing != null && baseline.tests.passing != null ? candidate.tests.passing - baseline.tests.passing : null, nativePassing: candidate.nativeTests.passing, addedBehaviorPassing: candidate.addedBehaviorTests.passing, addedBehaviorDelta: candidate.tests.passing != null && candidate.nativeTests.passing != null ? candidate.tests.passing - candidate.nativeTests.passing : null, baselineExitCode: baseline.tests.exitCode, candidateExitCode: candidate.tests.exitCode } };
  });
  const receipt = receiptForExperiment({
    command: `node tools/qualify-opentype.js ${process.argv.slice(2).join(' ')}`,
    source,
    baselines: [...baselineResults.entries()].map(([sha, result]) => ({ sha, ...result, provenance: 'actual parent SHA for each candidate using this parent' })),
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
    sharedQualifiedTests: sharedQualifiedTests(results),
    unknowns: unknownShas.map((sha) => ({ sha, reason: 'not present in local checkout' })),
    policy: { historicalVerdictsChanged: false, zeroMutantsAreNotPass: true, timeoutIsSeparateFromKill: true },
    provenance: { source: 'local git checkout', candidateParents: 'git rev-parse SHA^', changedRanges: 'git diff --unified=0 parent candidate' },
    historicalLimitations: ['reconstructed local evidence is not the historical Sonar/Stryker gate', 'missing raw reports remain unknown'],
    rawPointers: results.map((result) => ({ sha: result.sha, parent: result.parent, ranges: result.ranges, directMutation: result.mutation ?? null, widerMutation: result.mutationEvidence?.wider ?? null, rawMutants: result.mutation?.rawMutants ?? [], widerRawMutants: result.mutationEvidence?.wider?.result?.rawMutants ?? [], survivorExperiment: result.survivorExperiment ?? null })),
    reconstructed: true,
    reconstructionNote: 'isolated local replay of actual commit SHAs with independently asserted CPAL behavior, native-versus-added test counts, deterministic replay of the exact recorded ArithmeticOperator survivor, and a measured enclosing-function fallback for zero direct mutants; direct and wider mutation evidence remain separate and wider mutants never satisfy the direct-evidence policy; not the historical runner receipt; historical verdicts remain unchanged',
  });
  const output = JSON.stringify(receipt, null, 2);
  if (options.out) writeFileSync(resolve(options.out), `${output}\n`); else console.log(output);
}

main();
