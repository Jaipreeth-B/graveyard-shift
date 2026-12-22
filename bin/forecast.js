#!/usr/bin/env node
import { execFile as nodeExecFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isPathAllowed, loadConfig, readToken } from '../src/config.js';
import { enclosingBlock, mutateRange } from '../src/crew/prover.js';
import { readRefuseList } from '../src/shift/refuse-list.js';
import { isCrewPidAlive } from '../src/shift/process-identity.js';
import { issueVerdict, retryReason } from '../src/shift/forecast-build.js';
import { createSonarClient } from '../src/sonar/client.js';
import { istIso, writeAtomicDurable } from '../src/run/run-dir.js';

const REPORT = join('reports', 'mutation.json');
const MAX_BUFFER = 64 * 1024 * 1024;
const tempCopies = new Set();
let activeStrykerChild = null;

function runFile(file, args, options = {}, execFileImpl = nodeExecFile) {
  const { onChild, ...execOptions } = options;
  return new Promise((resolvePromise) => {
    const child = execFileImpl(file, args, execOptions, (error, stdout, stderr) => {
      resolvePromise({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
    onChild?.(child);
  });
}

function issueFile(issue) {
  return String(issue.file ?? issue.component ?? '').replace(/^[^:]+:/, '');
}

function rangesForIssues(issues) {
  const grouped = new Map();
  for (const issue of issues) {
    const ranges = grouped.get(issue.file) ?? [];
    ranges.push([...issue.range]);
    grouped.set(issue.file, ranges);
  }
  const merged = [];
  for (const [file, ranges] of grouped) {
    ranges.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const range of ranges) {
      const last = out.at(-1);
      if (last && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
      else out.push([...range]);
    }
    for (const [start, end] of out) merged.push(`${file}:${start}-${end}`);
  }
  return merged;
}

function issueLineSpecs(issues) {
  return [...new Set(issues.map((issue) => `${issue.file}:${issue.line}-${issue.line}`))];
}

async function git(target, args, cwd, execFileImpl) {
  const result = await runFile(target.gitBin ?? 'git', args, { cwd, maxBuffer: MAX_BUFFER }, execFileImpl);
  if (result.code !== 0) throw new Error(`git ${args[0]} failed: ${lastLines(result.stderr)}`);
  return result.stdout.trim();
}

async function stagingRevision(target, execFileImpl) {
  try {
    return await git(target, ['rev-parse', `refs/remotes/origin/${target.stagingBranch}`], target.dir, execFileImpl);
  } catch {
    return git(target, ['rev-parse', target.stagingBranch], target.dir, execFileImpl);
  }
}

function redact(text, token) { return token ? String(text).split(token).join('***') : String(text); }

function lastLines(text, count = 8) {
  return String(text ?? '').trim().split(/\r?\n/).slice(-count).join('\n');
}

async function runStryker(copy, configPath, mutate, concurrency, execFileImpl, token) {
  const reportPath = join(copy, REPORT);
  await rm(reportPath, { force: true });
  const result = await runFile('node_modules/.bin/stryker', [
    'run', configPath, '--mutate', mutate, '--concurrency', String(concurrency), '--reporters', 'json',
  ], { cwd: copy, maxBuffer: MAX_BUFFER, onChild: (child) => { activeStrykerChild = child; } }, execFileImpl);
  activeStrykerChild = null;
  if (!existsSync(reportPath)) {
    if (result.code === 0 || /no mutants/i.test(`${result.stdout}\n${result.stderr}`)) return { report: { files: {} }, result };
    throw new Error(`Stryker failed (exit ${result.code}): ${redact(lastLines(result.stdout + '\n' + result.stderr), token)}`);
  }
  let report;
  try {
    report = JSON.parse(await readFile(reportPath, 'utf8'));
  } catch {
    throw new Error(`Stryker produced an unreadable report: ${redact(lastLines(result.stdout + '\n' + result.stderr), token)}`);
  }
  if (result.code !== 0) throw new Error(`Stryker failed (exit ${result.code}): ${redact(lastLines(result.stdout + '\n' + result.stderr), token)}`);
  return { report, result };
}

async function prepareCopy(target, revision, execFileImpl) {
  const status = await git(target, ['status', '--porcelain'], target.dir, execFileImpl);
  if (status) throw new Error(`target checkout is dirty; refusing forecast copy for ${target.name}`);
  const copy = await mkdtemp(join(tmpdir(), 'gs-forecast-'));
  tempCopies.add(copy);
  try {
    const copied = await runFile('cp', ['-a', '--reflink=auto', `${target.dir}/.`, `${copy}/`], { maxBuffer: MAX_BUFFER }, execFileImpl);
    if (copied.code !== 0) throw new Error('could not copy target checkout');
    await git(target, ['reset', '--hard'], copy, execFileImpl);
    await git(target, ['checkout', '--detach', revision], copy, execFileImpl);
    await git(target, ['remote', 'remove', 'origin'], copy, execFileImpl);
    await Promise.all(['.stryker-tmp', '.scannerwork', 'reports', 'coverage'].map((name) => rm(join(copy, name), { recursive: true, force: true })));
    return copy;
  } catch (error) {
    await rm(copy, { recursive: true, force: true });
    tempCopies.delete(copy);
    throw error;
  }
}

async function loadInstrumenter(copy) {
  const requireFromCopy = createRequire(join(copy, 'package.json'));
  let packagePath;
  try {
    packagePath = requireFromCopy.resolve('@stryker-mutator/instrumenter/package.json');
  } catch {
    packagePath = join(copy, 'node_modules', '@stryker-mutator', 'instrumenter', 'package.json');
  }
  const base = dirname(packagePath);
  const instrumenterPath = join(base, 'dist', 'src', 'index.js');
  const typedInject = createRequire(packagePath).resolve('typed-inject');
  const [{ createInstrumenter }, { createInjector }] = await Promise.all([
    import(pathToFileURL(instrumenterPath).href),
    import(pathToFileURL(typedInject).href),
  ]);
  const log = new Proxy({}, { get: (_, key) => String(key).startsWith('is') ? () => false : () => {} });
  const inst = createInjector().provideValue('logger', log).provideValue('options', {}).injectFunction(createInstrumenter);
  return (file, content) => inst.instrument([{ name: file, content, mutate: true }], {
    plugins: null, excludedMutations: [], ignorers: [], noHeader: true,
  });
}

async function discoverMutants(copy, files) {
  let instrument;
  try {
    instrument = await loadInstrumenter(copy);
  } catch {
    return new Map([...files.keys()].map((file) => [file, null]));
  }
  const found = new Map();
  for (const [file, content] of files) {
    try {
      const result = await instrument(file, content);
      found.set(file, (result?.mutants ?? []).map((mutant) => ({
        start: mutant.location.start.line + 1,
        end: mutant.location.end.line + 1,
        ignored: mutant.status === 'Ignored',
      })).filter((mutant) => !mutant.ignored));
    } catch {
      found.set(file, null);
    }
  }
  return found;
}

function eligibleIssues(raw, target, refuseList) {
  const refused = refuseList.issues ?? {};
  const prior = new Set(target.priorRefusalKeys ?? []);
  return raw
    .filter((issue) => issue.status === undefined || issue.status === 'OPEN')
    .map((issue) => ({ ...issue, file: issueFile(issue), line: Number(issue.line) }))
    .filter((issue) => Number.isInteger(issue.line) && target.allowedRules.includes(issue.rule) && isPathAllowed(issue.file, target))
    .filter((issue) => {
      const refusal = refused[issue.key];
      return !prior.has(issue.key) && (!refusal || retryReason(refusal));
    });
}

function countLineMutants(mutants, line) {
  return (mutants ?? []).filter((mutant) => mutant.start === line && mutant.end === line).length;
}

function countRangeMutants(mutants, range) {
  return (mutants ?? []).filter((mutant) => mutant.start >= range[0] && mutant.end <= range[1]).length;
}

function everyIssueLineMutantCrashes(report, discovered, issue) {
  const wanted = String(issue.file ?? '').replaceAll('\\', '/').replace(/^\.\/+/, '');
  const reported = [];
  for (const [path, entry] of Object.entries(report?.files ?? {})) {
    const normalized = String(path ?? '').replaceAll('\\', '/').replace(/^\.\/+/, '');
    if (normalized !== wanted) continue;
    for (const mutant of entry?.mutants ?? []) {
      const start = mutant.location?.start?.line;
      const end = mutant.location?.end?.line ?? start;
      if (mutant.status !== 'Ignored' && start === issue.line && end >= issue.range[0] && end <= issue.range[1]) reported.push(mutant);
    }
  }
  const discoveredOnLine = (discovered ?? []).filter((mutant) => mutant.start === issue.line && mutant.end >= issue.range[0] && mutant.end <= issue.range[1]);
  return reported.length > 0 && reported.length >= discoveredOnLine.length
    && reported.every((mutant) => mutant.status === 'RuntimeError' || mutant.status === 'CompileError');
}

async function forecastTarget({ target, config, sonarClient, concurrency, now = () => new Date(), execFileImpl = nodeExecFile, token, discoverMutantsImpl = discoverMutants, runStrykerImpl = runStryker }) {
  const started = Date.now();
  const measuredAt = istIso(now());
  const raw = await sonarClient.searchIssues({ projectKey: target.key, branch: target.stagingBranch, statuses: 'OPEN' });
  const refuseList = readRefuseList(config.runsDir);
  const issues = eligibleIssues(raw, target, refuseList);
  const revision = await stagingRevision(target, execFileImpl);
  const status = await git(target, ['status', '--porcelain'], target.dir, execFileImpl);
  if (status) throw new Error(`target checkout is dirty; refusing forecast copy for ${target.name}`);
  if (!issues.length) return { target: target.name, sourceRevision: revision, measuredAt, issues: {}, seconds: elapsed(started) };

  let copy;
  try {
    copy = await prepareCopy(target, revision, execFileImpl);
    const sourceByFile = new Map();
    for (const issue of issues) {
      if (!sourceByFile.has(issue.file)) sourceByFile.set(issue.file, await readFile(join(copy, issue.file), 'utf8'));
      issue.range = enclosingBlock(sourceByFile.get(issue.file), [issue.line, issue.line], { maxLines: target.maxMutateLines ?? 200 }) ?? mutateRange([issue.line, issue.line]);
    }
    const discovered = await discoverMutantsImpl(copy, sourceByFile);
    const impossible = new Set();
    const expected = new Set();
    const stepA = [];
    for (const issue of issues) {
      const mutants = discovered.get(issue.file);
      if (mutants && !mutants.some((mutant) => mutant.start === issue.line && mutant.end <= issue.range[1])) impossible.add(issue.key);
      else {
        if (mutants?.some((mutant) => mutant.start === issue.line && mutant.end <= issue.range[1])) expected.add(issue.key);
        if (mutants && countLineMutants(mutants, issue.line) > 0) stepA.push(issue);
      }
    }
    const stepAMutants = stepA.reduce((sum, issue) => sum + countLineMutants(discovered.get(issue.file), issue.line), 0);
    console.log(`${target.name}: ${issues.length} issues; step A ${stepA.length} issues/${stepAMutants} mutants`);

    const result = {};
    const decided = new Map();
    if (stepA.length) {
      const lineRun = await runStrykerImpl(copy, target.strykerConfigPath, issueLineSpecs(stepA).join(','), concurrency, execFileImpl, token);
      for (const issue of stepA) {
        const verdict = issueVerdict({ report: lineRun.report, file: issue.file, line: issue.line, range: issue.range, minScore: config.minMutationScore });
        if (verdict.changedLine.survived > 0 || verdict.changedLine.noCoverage > 0) decided.set(issue.key, verdict);
      }
    }
    const fullIssues = issues.filter((issue) => !impossible.has(issue.key) && !decided.has(issue.key));
    const stepBMutants = fullIssues.reduce((sum, issue) => sum + countRangeMutants(discovered.get(issue.file), issue.range), 0);
    console.log(`${target.name}: step B ${fullIssues.length} issues/${stepBMutants} mutants`);
    if (fullIssues.length) {
      const fullReport = (await runStrykerImpl(copy, target.strykerConfigPath, rangesForIssues(fullIssues).join(','), concurrency, execFileImpl, token)).report;
      for (const issue of fullIssues) {
        const verdict = issueVerdict({ report: fullReport, file: issue.file, line: issue.line, range: issue.range, minScore: config.minMutationScore });
        if (expected.has(issue.key) && verdict.changedLine.total === 0) {
          const discoveredForIssue = discovered.get(issue.file);
          if (everyIssueLineMutantCrashes(fullReport, discoveredForIssue, issue)) {
            decided.set(issue.key, {
              ...verdict,
              verdict: 'impossible',
              reason: 'every planted bug on the issue line crashes the tests, so none can be scored',
            });
          } else {
            console.warn(`${target.name}: full mutation report missing expected mutant at ${issue.file}:${issue.line}; leaving issue unknown`);
          }
        } else decided.set(issue.key, verdict);
      }
    }
    for (const issue of issues) {
      if (impossible.has(issue.key)) {
        result[issue.key] = {
          verdict: 'impossible', rule: issue.rule, file: issue.file, line: issue.line, range: issue.range,
          changedLine: { killed: 0, total: 0 }, function: { killed: 0, total: 0 },
          reason: 'no mutant starts on the issue line and ends inside the mutation range',
          ...(refuseList.issues?.[issue.key] && retryReason(refuseList.issues[issue.key]) ? { retry: retryReason(refuseList.issues[issue.key]) } : {}),
        };
        continue;
      }
      const verdict = decided.get(issue.key);
      if (!verdict) continue;
      result[issue.key] = {
        verdict: verdict.verdict, rule: issue.rule, file: issue.file, line: issue.line, range: issue.range,
        changedLine: { killed: verdict.changedLine.killed, total: verdict.changedLine.total },
        function: { killed: verdict.function.killed, total: verdict.function.total }, reason: verdict.reason,
        ...(refuseList.issues?.[issue.key] && retryReason(refuseList.issues[issue.key]) ? { retry: retryReason(refuseList.issues[issue.key]) } : {}),
      };
    }
    return { target: target.name, sourceRevision: revision, measuredAt, issues: result, seconds: elapsed(started) };
  } finally {
    if (copy) {
      await rm(copy, { recursive: true, force: true });
      tempCopies.delete(copy);
    }
  }
}

function elapsed(started) { return Math.round((Date.now() - started) / 100) / 10; }

function activeShift(runsDir) {
  if (!existsSync(runsDir)) return false;
  for (const entry of readdirSync(runsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pidPath = join(runsDir, entry.name, 'worker.pid');
    if (!existsSync(pidPath)) continue;
    const pid = Number(readFileSync(pidPath, 'utf8').trim());
    if (isCrewPidAlive(pid, 'shift.js', entry.name)) return true;
  }
  return false;
}

export async function buildForecast({ config = loadConfig(), targets = config.targets, sonarClient, concurrency = 2, selectedTargets = null, now = () => new Date(), execFileImpl = nodeExecFile, token, forecastTargetImpl = forecastTarget } = {}) {
  if (activeShift(config.runsDir)) throw new Error('refusing to run while a shift is alive');
  const chosen = selectedTargets?.length ? targets.filter((target) => selectedTargets.includes(target.name)) : targets;
  if (selectedTargets?.length && chosen.length !== new Set(selectedTargets).size) {
    const unknown = selectedTargets.filter((name) => !targets.some((target) => target.name === name));
    throw new Error(`unknown target: ${unknown.join(', ')}`);
  }
  const output = { version: 1, measuredAt: istIso(now()), minMutationScore: config.minMutationScore, targets: {} };
  let failed = false;
  for (const target of chosen) {
    try {
      const result = await forecastTargetImpl({ target, config, sonarClient, concurrency, now, execFileImpl, token });
      output.targets[target.name] = { measuredAt: result.measuredAt, sourceRevision: result.sourceRevision, issues: result.issues };
      console.log(`${target.name}: ${summarize(result.issues)} (${result.seconds}s)`);
    } catch (error) {
      failed = true;
      console.error(`${target.name}: forecast failed: ${String(error?.message ?? error).replaceAll(config.token ?? '\0', '***')}`);
    }
  }
  return { output, failed };
}

export function mergeSelectedTargets(existing, output, selectedTargets) {
  if (!selectedTargets?.length) return output;
  return { ...output, targets: { ...(existing?.targets ?? {}), ...output.targets } };
}

function summarize(issues) {
  const counts = { provable: 0, weak: 0, impossible: 0 };
  for (const issue of Object.values(issues)) counts[issue.verdict]++;
  return `${counts.provable} provable, ${counts.weak} weak, ${counts.impossible} impossible`;
}

function parseArgs(argv) {
  const selectedTargets = [];
  let concurrency = 2;
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--target') selectedTargets.push(argv[++i]);
    else if (argv[i] === '--concurrency') concurrency = Number(argv[++i]);
    else if (argv[i] === '--out') out = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!Number.isInteger(concurrency) || concurrency <= 0) throw new Error('--concurrency needs a positive whole number');
  return { selectedTargets, concurrency, out };
}

async function cleanTempCopies() {
  try { activeStrykerChild?.kill?.('SIGTERM'); } catch {}
  await Promise.all([...tempCopies].map((copy) => rm(copy, { recursive: true, force: true })));
  tempCopies.clear();
}

async function main() {
  process.once('SIGINT', async () => { await cleanTempCopies(); process.exit(130); });
  process.once('SIGTERM', async () => { await cleanTempCopies(); process.exit(143); });
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const token = readToken(config);
  const sonarClient = createSonarClient({ host: config.sonarHost, token });
  const { output, failed } = await buildForecast({ config, sonarClient, concurrency: args.concurrency, selectedTargets: args.selectedTargets, token });
  const out = args.out ?? join(config.runsDir, 'forecast.json');
  if (args.selectedTargets.length && existsSync(out)) {
    const prior = JSON.parse(await readFile(out, 'utf8'));
    Object.assign(output, mergeSelectedTargets(prior, output, args.selectedTargets));
  }
  writeAtomicDurable(out, `${JSON.stringify(output, null, 2)}\n`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`forecast failed: ${error?.message ?? error}`); process.exitCode = 1; });
}

export { forecastTarget, rangesForIssues, parseArgs, runStryker };
