#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crossFixComparison, receiptForExperiment } from '../src/offline/evidence.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEFAULT_FACTS = join(ROOT, 'runs/2026-12-19T1623-shift/report-facts.json');
const DEFAULT_SHAS = ['481b5e665eeca3c7f3053246e59604fd6e914d50', '936d918f3cb37a710b48994c7ea478dd1d94d1ab'];
const TEST_ARGS = ['node_modules/.bin/mocha', '--recursive', '--ignore', 'test/dist.spec.mjs'];

function args(argv) {
  const out = { repo: `${process.env.HOME ?? ''}/ns-work/opentype.js`, facts: DEFAULT_FACTS, out: null, shas: [], mutate: true };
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
  const result = run(repo, 'git', ['cat-file', '-e', `${sha}^{commit}`]);
  return result.code === 0;
}
function copyDeps(source, destination) {
  const deps = join(source, 'node_modules');
  if (existsSync(deps)) cpSync(deps, join(destination, 'node_modules'), { recursive: true, dereference: true });
}
function qualifyOne(source, sha, line, mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'opentype-qualification-'));
  try {
    const clone = run(tmpdir(), 'git', ['clone', '--quiet', '--no-hardlinks', '--local', source, dir]);
    if (clone.code !== 0) throw new Error(`clone failed: ${clone.stderr.trim()}`);
    copyDeps(source, dir);
    mkdirSync(join(dir, 'config'), { recursive: true });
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
    } else if (mutate) result.unknowns.push('mutation not run because tests failed');
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const options = args(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node tools/qualify-opentype.js [--repo DIR] [--facts FILE] [--sha SHA] [--all-candidates] [--no-mutation] [--out FILE]');
    console.log('Copies the local checkout, runs tests and focused Stryker per available SHA, and writes an inspectable offline receipt.');
    return;
  }
  const source = resolve(options.repo);
  if (!existsSync(source)) throw new Error(`OpenType checkout not found: ${source}`);
  const facts = factCandidates(options.facts);
  const bySha = new Map(facts.map((fix) => [fix.commit, fix]));
  const requested = options.all ? facts.map((fix) => fix.commit) : (options.shas.length ? options.shas : DEFAULT_SHAS);
  const shas = [...new Set(requested)].filter((sha) => verifySha(source, sha));
  const unknownShas = [...new Set(requested)].filter((sha) => !verifySha(source, sha));
  const baseline = shas.length ? run(source, 'git', ['rev-parse', `${shas[0]}^`]).stdout.trim() : null;
  const baselineResult = baseline ? qualifyOne(source, baseline, bySha.get(shas[0])?.issue?.line ?? 97, options.mutate) : null;
  const results = shas.map((sha) => qualifyOne(source, sha, bySha.get(sha)?.issue?.line ?? null, options.mutate));
  const receipt = receiptForExperiment({ command: `node tools/qualify-opentype.js ${process.argv.slice(2).join(' ')}`, source, baseline: baselineResult ? { ...baselineResult, provenance: 'actual parent SHA of first candidate' } : null, candidates: results, crossFix: crossFixComparison(results), unknowns: unknownShas.map((sha) => ({ sha, reason: 'not present in local checkout' })), reconstructed: true, reconstructionNote: 'isolated local replay of actual commit SHAs; not the historical runner receipt' });
  const output = JSON.stringify(receipt, null, 2);
  if (options.out) writeFileSync(resolve(options.out), `${output}\n`); else console.log(output);
}

main();
