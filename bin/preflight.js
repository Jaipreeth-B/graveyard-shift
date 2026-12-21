#!/usr/bin/env node

import { accessSync, constants, existsSync, readFileSync } from 'node:fs';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

const execFile = promisify(execFileCallback);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const QUEUE_PATH = join(REPO_ROOT, 'dashboard/reports/v7-queue.json');
const REQUIRED_MODEL = 'gpt-5.6-luna';

function item(kind, message, blocker = kind === 'missing' || kind === 'blocked') {
  return { kind, message, blocker };
}

function targetLabel(target) {
  return target.name || target.key || target.repo || target.dir;
}

function resolveStrykerPath(target, repoRoot) {
  const configured = target.strykerConfigPath || 'stryker.conf.json';
  return isAbsolute(configured) ? configured : resolve(repoRoot, configured);
}

async function command(runCommand, file, args, options = {}) {
  try {
    const result = await runCommand(file, args, options);
    return { ok: true, stdout: String(result?.stdout ?? '').trim(), stderr: String(result?.stderr ?? '').trim() };
  } catch (error) {
    return { ok: false, error, stdout: String(error?.stdout ?? '').trim(), stderr: String(error?.stderr ?? '').trim() };
  }
}

async function executable(runCommand, executablePath, cwd, timeoutMs) {
  if (isAbsolute(executablePath) || executablePath.includes('/')) {
    try {
      accessSync(isAbsolute(executablePath) ? executablePath : resolve(cwd, executablePath), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  return (await command(runCommand, 'sh', ['-c', 'command -v "$1"', 'preflight', executablePath], { cwd, timeout: timeoutMs })).ok;
}

function targetCommandExecutables(target, targetDir) {
  const commands = [target.testCommand, target.coverageCommand].filter(Boolean);
  return [...new Set(commands.map((parts) => parts?.[0]).filter(Boolean))]
    .map((executablePath) => executablePath.includes('/') ? resolve(targetDir, executablePath) : executablePath);
}

function readQueue(queuePath, readFile = readFileSync) {
  try {
    return JSON.parse(readFile(queuePath, 'utf8'));
  } catch (error) {
    return { error };
  }
}

function validQueue(queue) {
  return Array.isArray(queue) && queue.every((entry) => entry && typeof entry === 'object' && typeof entry.repo === 'string' && entry.repo.trim());
}

function configuredRepositoryIdentity(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const candidate = value.trim().replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  return /^[^/]+\/[^/]+$/.test(candidate) ? candidate.toLowerCase() : null;
}

function originRepositoryIdentity(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim();
  let pathname;
  try {
    if (raw.startsWith('https://')) {
      const url = new URL(raw);
      if (url.hostname.toLowerCase() !== 'github.com' || url.username || url.password || url.search || url.hash || (url.port && url.port !== '443')) return null;
      pathname = url.pathname;
    } else if (raw.startsWith('ssh://')) {
      const url = new URL(raw);
      if (url.hostname.toLowerCase() !== 'github.com' || (url.username && url.username !== 'git') || url.password || url.search || url.hash || (url.port && url.port !== '22')) return null;
      pathname = url.pathname;
    } else {
      const match = /^git@github\.com:([^?#]+)$/.exec(raw);
      if (!match) return null;
      pathname = match[1];
    }
  } catch {
    return null;
  }
  return configuredRepositoryIdentity(pathname);
}

async function checkTarget(target, config, options, queueByRepo) {
  const { exists = existsSync, runCommand, repoRoot, env, timeoutMs } = options;
  const label = targetLabel(target);
  const targetDir = resolve(target.dir);
  const results = [];
  if (!exists(targetDir)) return [item('missing', `${label}: target checkout missing (${targetDir})`)];
  for (const [relative, description] of [['.git', 'git checkout'], ['package.json', 'package.json'], ['node_modules', 'node_modules']]) {
    if (!exists(join(targetDir, relative))) results.push(item('missing', `${label}: ${description} missing`));
  }
  const strykerPath = resolveStrykerPath(target, repoRoot);
  if (!exists(strykerPath)) results.push(item('missing', `${label}: Stryker config missing (${strykerPath})`));

  for (const executablePath of targetCommandExecutables(target, targetDir)) {
    if (!(await executable(runCommand, executablePath, targetDir, timeoutMs))) {
      results.push(item('missing', `${label}: required executable missing (${executablePath})`));
    }
  }
  if (target.name === 'mathjs' || target.key?.includes('mathjs')) {
    const adapter = join(repoRoot, 'tools/math-mutation/node_modules');
    if (!exists(adapter)) results.push(item('missing', `${label}: pinned math mutation adapter missing (${adapter})`));
  }
  if (!exists(join(targetDir, '.git'))) return results;

  const gitOptions = { cwd: targetDir, env: { ...env, GIT_OPTIONAL_LOCKS: '0' }, timeout: timeoutMs, encoding: 'utf8', windowsHide: true };
  const [status, branch, sha, origin] = await Promise.all([
    command(runCommand, config.gitBin, ['status', '--porcelain', '--untracked-files=all'], gitOptions),
    command(runCommand, config.gitBin, ['branch', '--show-current'], gitOptions),
    command(runCommand, config.gitBin, ['rev-parse', 'HEAD'], gitOptions),
    command(runCommand, config.gitBin, ['remote', 'get-url', 'origin'], gitOptions),
  ]);
  if (!status.ok || !branch.ok || !sha.ok) {
    results.push(item('blocked', `${label}: git read-only check failed or timed out`));
    return results;
  }
  if (status.stdout) results.push(item('blocked', `${label}: worktree is dirty`));
  const configuredIdentity = configuredRepositoryIdentity(target.repo);
  const originIdentity = origin.ok ? originRepositoryIdentity(origin.stdout) : null;
  if (!configuredIdentity || !originIdentity || originIdentity !== configuredIdentity) {
    results.push(item('blocked', `${label}: local origin is missing, malformed, or does not match the configured GitHub repository identity`));
  }
  const saved = queueByRepo.get(target.repo);
  if (target.stagingBranch && branch.stdout !== target.stagingBranch) {
    results.push(item('blocked', `${label}: local branch ${branch.stdout || '(detached)'} differs from configured staging branch ${target.stagingBranch}`));
  }
  if (saved) {
    if (saved.stagingBranch && branch.stdout !== saved.stagingBranch) results.push(item('stale', `${label}: saved queue branch ${saved.stagingBranch} differs from local ${branch.stdout || '(detached)'}`));
    if (saved.sha && sha.stdout !== saved.sha) results.push(item('stale', `${label}: saved queue SHA ${saved.sha.slice(0, 12)} differs from local ${sha.stdout.slice(0, 12)}`));
  }
  return results;
}

export async function runPreflight(options = {}) {
  const env = options.env || process.env;
  const config = options.config || loadConfig(env);
  const repoRoot = options.repoRoot || REPO_ROOT;
  const exists = options.exists || existsSync;
  const readFile = options.readFile || readFileSync;
  const runCommand = options.runCommand || execFile;
  const timeoutMs = options.timeoutMs || 5000;
  const queuePath = options.queuePath || QUEUE_PATH;
  const results = [];
  const queue = readQueue(queuePath, readFile);
  const queueIsValid = validQueue(queue);
  const queueByRepo = new Map(queueIsValid ? queue.map((entry) => [entry.repo, entry]) : []);

  if (queue?.error) results.push(item('missing', `saved queue snapshot cannot be read (${queuePath})`));
  else if (!queueIsValid) results.push(item('blocked', `saved queue snapshot is invalid (${queuePath})`));
  else if (queue.length === 0) results.push(item('blocked', `saved queue snapshot is empty (${queuePath})`));
  const snapshot = queueIsValid ? {
    targets: queue.length,
    open: queue.reduce((sum, entry) => sum + Number(entry.open || 0), 0),
    eligible: queue.reduce((sum, entry) => sum + Number(entry.eligible || 0), 0),
    breakdown: queue.map((entry) => ({ name: entry.name, open: entry.open || 0, eligible: entry.eligible || 0 })),
  } : { targets: 0, open: 0, eligible: 0, breakdown: [] };

  for (const required of [config.gitBin, process.execPath, 'npm']) {
    if (!(await executable(runCommand, required, repoRoot, timeoutMs))) results.push(item('missing', `required executable missing (${required})`));
  }
  for (const required of [config.tirionBin, config.ghBin]) {
    if (!(await executable(runCommand, required, repoRoot, timeoutMs))) results.push(item('missing', `required executable missing (${required})`));
  }

  const tokenPresent = env.SONAR_TOKEN !== undefined
    ? Boolean(String(env.SONAR_TOKEN).trim())
    : (() => {
      try { return Boolean(readFile(config.tokenFile, 'utf8').trim()); } catch { return false; }
    })();
  if (!tokenPresent) results.push(item('missing', 'Sonar token is missing or blank (presence checked; value not displayed)'));

  if (!config.tirionProviderProfile || !config.tirionModel || !config.tirionFallbackProfile || !config.tirionFallbackModel) {
    results.push(item('blocked', 'Tirion primary and fallback profile/model configuration is incomplete'));
  }
  if (config.tirionModel !== REQUIRED_MODEL) {
    results.push(item('blocked', `Tirion primary model ${config.tirionModel || '(missing)'} is not the required local readiness model ${REQUIRED_MODEL}`));
  }
  const profiles = [config.tirionProviderProfile, config.tirionFallbackProfile];
  if (profiles.some((profile) => typeof profile !== 'string' || !profile.trim())) {
    results.push(item('blocked', 'Tirion provider profiles must be explicitly configured and non-blank'));
  }
  const live = [
    item('unknown', 'Git write authorization: UNKNOWN (not checked; this preflight is read-only)', false),
    item('unknown', 'Sonar authorization: UNKNOWN (not checked; token presence is not authorization)', false),
    item('unknown', 'Tirion and GitHub live permissions, remote state, and queue freshness are UNKNOWN unless separately checked; local PASS does not prove operational readiness', false),
    item('unknown', `Tirion primary=${config.tirionProviderProfile}/${config.tirionModel}; fallback=${config.tirionFallbackProfile}/${config.tirionFallbackModel}; same-provider fallback is not independent; authentication is not verified`, false),
  ];
  results.push(...live);
  for (const target of config.targets || []) results.push(...await checkTarget(target, config, { exists, runCommand, repoRoot, env, timeoutMs }, queueByRepo));
  return { ok: !results.some((result) => result.blocker), results, snapshot, queuePath, config };
}

export function formatHuman(report) {
  const lines = [`local readiness preflight: ${report.ok ? 'PASS' : 'BLOCKED'}`, `saved queue snapshot: ${report.snapshot.eligible} eligible / ${report.snapshot.open} open across ${report.snapshot.targets} targets`];
  for (const entry of report.snapshot.breakdown) lines.push(`  snapshot ${entry.name}: ${entry.eligible} eligible / ${entry.open} open`);
  for (const result of report.results) lines.push(`- ${result.kind}: ${result.message}`);
  return `${lines.join('\n')}\n`;
}

async function main() {
  const json = process.argv.includes('--json');
  const report = await runPreflight();
  process.stdout.write(json ? `${JSON.stringify({ ok: report.ok, snapshot: report.snapshot, results: report.results }, null, 2)}\n` : formatHuman(report));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
