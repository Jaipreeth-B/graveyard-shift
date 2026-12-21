import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Stable, human-readable identity for scheduler policy data. */
export function canonicalIdentity(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalIdentity).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort((a, b) => a.localeCompare(b)).map((key) => `${JSON.stringify(key)}:${canonicalIdentity(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export function policyKeyFor(config = {}) {
  return canonicalIdentity({ allowedRules: config.allowedRules ?? [], allowedPaths: config.allowedPaths ?? [] });
}

/** The committed source identity used for learning; never hashes the failed candidate patch. */
export function sourceRevisionFor(config = {}, file = null) {
  try {
    const cwd = config.targetDir;
    const git = config.gitBin || '/usr/bin/git';
    const commit = execFileSync(git, ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
    if (!file) return commit || null;
    const blob = execFileSync(git, ['rev-parse', `HEAD:${String(file).replaceAll('\\\\', '/')}`], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
    return commit && blob ? `${commit}:${blob}` : (commit || null);
  } catch {
    return null;
  }
}

const DEFAULT_TEST_COMMAND = [
  'node_modules/.bin/nyc', '--reporter=lcov', '--reporter=text-summary',
  'node_modules/.bin/mocha', '--require', '@babel/register', '--reporter', 'dot', '--recursive',
];

/**
 * Builds the crew configuration from environment variables.
 * @param {Record<string, string | undefined>} [env]
 * @returns {Readonly<{sonarHost: string, sonarOrg: string, targetProjectKey: string,
 *   targetDir: string, stagingBranch: string, tokenFile: string, runsDir: string,
 *   sonarMcpUrl: string, allowedRules: readonly string[], tirionBin: string, gitBin: string, tirionModel: string,
 *   tirionProviderProfile: string, tirionMaxRequests: number, tirionTimeoutMs: number,
 *   maxChangedLines: number, targetTestCommand: readonly string[], strykerConfigPath: string,
 *   minMutationScore: number, pushStaging: boolean, maxMutateLines: number, confirmOnStaging: boolean,
 *   drillDir: string, drillProjectKey: string, omegaBin: string, ghBin: string, targetRepo: string,
 *   targetMainBranch: string, openPr: boolean, allowedPaths: readonly string[], maxTirionCalls: number,
 *   commandTimeoutMs: number, tirionFallbackProfile: string, tirionFallbackModel: string,
 *   fallbackBudgetUsd: number, maxShiftUsd: number}>}
 */
export function loadConfig(env = process.env) {
  const home = env.HOME || homedir();
  const rules = (env.ALLOWED_RULES ?? '').split(',').map((r) => r.trim()).filter(Boolean);
  const paths = (env.ALLOWED_PATHS !== undefined ? env.ALLOWED_PATHS : 'src/')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const defaultRules = Object.freeze(rules.length ? rules : ['javascript:S7773']);
  const defaultPaths = Object.freeze(paths.length ? paths : ['src/']);

  const targets = parseTargets(env, home, defaultRules, defaultPaths);

  return Object.freeze({
    sonarHost: env.SONAR_HOST || 'https://sonarcloud.io',
    sonarOrg: env.SONAR_ORG || 'mohanakrishna090033',
    targetProjectKey: targets[0].key,
    targetDir: targets[0].dir,
    stagingBranch: targets[0].stagingBranch,
    tokenFile: env.SONAR_TOKEN_FILE || `${home}/.config/night-shift/sonar-token`,
    runsDir: env.RUNS_DIR || join(REPO_ROOT, 'runs'),
    sonarMcpUrl: env.SONAR_MCP_URL || 'https://api.sonarcloud.io/mcp',
    allowedRules: targets[0].allowedRules,
    allowedPaths: targets[0].allowedPaths,
    targets,
    maxTirionCalls: positiveInt(env.MAX_TIRION_CALLS, 150),
    commandTimeoutMs: positiveInt(env.COMMAND_TIMEOUT_MS, 900000),
    tirionFallbackProfile: env.TIRION_FALLBACK_PROFILE || 'google',
    tirionFallbackModel: env.TIRION_FALLBACK_MODEL || 'gemini-3.5-flash',
    fallbackBudgetUsd: positiveNumber(env.FALLBACK_BUDGET_USD, 10),
    maxShiftUsd: positiveNumber(env.MAX_SHIFT_USD, 10),
    tirionBin: env.TIRION_BIN || `${home}/.local/bin/tirion`,
    gitBin: env.GIT_BIN || '/usr/bin/git',
    tirionModel: env.TIRION_MODEL || 'claude-opus-5-5',
    tirionProviderProfile: env.TIRION_BUILD_PROVIDER_PROFILE || 'claude_code',
    tirionMaxRequests: positiveInt(env.TIRION_MAX_REQUESTS, 25),
    tirionTimeoutMs: positiveInt(env.TIRION_TIMEOUT_MS, 300000),
    maxChangedLines: positiveInt(env.MAX_CHANGED_LINES, 20),
    targetTestCommand: targets[0].testCommand,
    strykerConfigPath: targets[0].strykerConfigPath,
    sonarSources: targets[0].sonarSources,
    sonarTests: targets[0].sonarTests,
    minMutationScore: fraction(env.MIN_MUTATION_SCORE, 0.8),
    pushStaging: env.PUSH_STAGING !== '0',
    maxMutateLines: positiveInt(env.MAX_MUTATE_LINES, 200),
    confirmOnStaging: env.CONFIRM_ON_STAGING !== '0',
    drillDir: env.DRILL_DIR || `${home}/ns-work/proving-ground`,
    drillProjectKey: env.DRILL_PROJECT_KEY || 'mohanakrishna090033_proving-ground',
    omegaBin: env.OMEGA_BIN || join(dirname(process.execPath), 'omega'),
    ghBin: env.GH_BIN || '/usr/bin/gh',
    targetRepo: targets[0].repo,
    targetMainBranch: targets[0].mainBranch,
    openPr: env.OPEN_PR !== '0',
  });
}

function expandHome(pathStr, home) {
  if (!pathStr || typeof pathStr !== 'string') return pathStr;
  return pathStr.startsWith('~/') ? join(home, pathStr.slice(2)) : pathStr;
}

function parseTargets(env, home, defaultRules, defaultPaths) {
  const targetsJson = env.TARGETS_JSON?.trim();
  let rawList;

  if (!targetsJson) {
    if (env.TARGET_DIR || env.TARGET_PROJECT_KEY) {
      const dir = expandHome(env.TARGET_DIR || `${home}/ns-work/validator.js`, home);
      const name = basename(dir);
      const single = Object.freeze({
        key: env.TARGET_PROJECT_KEY || 'mohanakrishna090033_validator-night-shift',
        name,
        dir,
        stagingBranch: env.STAGING_BRANCH || 'night-shift/staging',
        repo: env.TARGET_REPO || 'MohanaKrishna090033/validator.js',
        mainBranch: env.TARGET_MAIN_BRANCH || 'master',
        strykerConfigPath: env.STRYKER_CONFIG_PATH || join(REPO_ROOT, 'config', `stryker.${name}.json`),
        testCommand: Object.freeze([...DEFAULT_TEST_COMMAND]),
        coverageCommand: Object.freeze([...DEFAULT_TEST_COMMAND]),
        sonarSources: 'src',
        sonarTests: 'test',
        allowedPaths: defaultPaths,
        allowedRules: defaultRules,
      });
      return Object.freeze([single]);
    }

    const defaultTargetsPath = env.DEFAULT_TARGETS_PATH || join(REPO_ROOT, 'config', 'targets.json');
    if (existsSync(defaultTargetsPath)) {
      const content = readFileSync(defaultTargetsPath, 'utf8');
      rawList = JSON.parse(content);
    } else {
      const dir = expandHome(env.TARGET_DIR || `${home}/ns-work/validator.js`, home);
      const name = basename(dir);
      const single = Object.freeze({
        key: env.TARGET_PROJECT_KEY || 'mohanakrishna090033_validator-night-shift',
        name,
        dir,
        stagingBranch: env.STAGING_BRANCH || 'night-shift/staging',
        repo: env.TARGET_REPO || 'MohanaKrishna090033/validator.js',
        mainBranch: env.TARGET_MAIN_BRANCH || 'master',
        strykerConfigPath: env.STRYKER_CONFIG_PATH || join(REPO_ROOT, 'config', 'stryker.validator.json'),
        testCommand: Object.freeze([...DEFAULT_TEST_COMMAND]),
        coverageCommand: Object.freeze([...DEFAULT_TEST_COMMAND]),
        sonarSources: 'src',
        sonarTests: 'test',
        allowedPaths: defaultPaths,
        allowedRules: defaultRules,
      });
      return Object.freeze([single]);
    }
  } else if (targetsJson.startsWith('[')) {
    rawList = JSON.parse(targetsJson);
  } else {
    const filePath = expandHome(targetsJson, home);
    const content = readFileSync(resolve(filePath), 'utf8');
    rawList = JSON.parse(content);
  }

  if (!Array.isArray(rawList)) {
    throw new Error('TARGETS_JSON must be a JSON array or a file path containing a JSON array');
  }

  const list = rawList.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || !entry.dir) {
      throw new Error('Each target entry must be an object with a dir property');
    }
    const rawDir = (index === 0 && env.TARGET_DIR) ? env.TARGET_DIR : entry.dir;
    const dir = expandHome(rawDir, home);
    const name = (index === 0 && env.TARGET_DIR) ? basename(dir) : (entry.name || basename(dir));
    const rawKey = (index === 0 && env.TARGET_PROJECT_KEY) ? env.TARGET_PROJECT_KEY : (entry.key || entry.targetProjectKey);
    const key = rawKey || `mohanakrishna090033_${name}-night-shift`;
    const stagingBranch = (index === 0 && env.STAGING_BRANCH) ? env.STAGING_BRANCH : (entry.stagingBranch || 'night-shift/staging');
    const mainBranch = (index === 0 && env.TARGET_MAIN_BRANCH) ? env.TARGET_MAIN_BRANCH : (entry.mainBranch || entry.targetMainBranch || 'master');
    const repo = (index === 0 && env.TARGET_REPO) ? env.TARGET_REPO : (entry.repo || entry.targetRepo || `MohanaKrishna090033/${name}`);

    let strykerConfigPath;
    if (index === 0 && env.STRYKER_CONFIG_PATH) {
      strykerConfigPath = env.STRYKER_CONFIG_PATH;
    } else if (entry.strykerConfigPath) {
      strykerConfigPath = resolve(REPO_ROOT, expandHome(entry.strykerConfigPath, home));
    } else {
      strykerConfigPath = join(REPO_ROOT, 'config', `stryker.${name}.json`);
    }

    const testCommand = Object.freeze(
      entry.testCommand ? [...entry.testCommand] : (entry.targetTestCommand ? [...entry.targetTestCommand] : [...DEFAULT_TEST_COMMAND]),
    );
    const coverageCommand = entry.coverageCommand
      ? Object.freeze([...entry.coverageCommand])
      : (name === 'validator.js' || key?.includes('validator') ? Object.freeze([...DEFAULT_TEST_COMMAND]) : undefined);
    const sonarSources = entry.sonarSources || 'src';
    const sonarTests = entry.sonarTests || 'test';
    const entryRules = entry.allowedRules ? entry.allowedRules : defaultRules;
    const entryPaths = entry.allowedPaths ? entry.allowedPaths : defaultPaths;
    const maxMutateLines = entry.maxMutateLines !== undefined ? positiveInt(entry.maxMutateLines, 200) : undefined;
    const priorRefusalKeys = entry.priorRefusalKeys !== undefined
      ? Object.freeze([...entry.priorRefusalKeys])
      : undefined;

    return Object.freeze({
      key,
      name,
      dir,
      stagingBranch,
      repo,
      mainBranch,
      strykerConfigPath,
      testCommand,
      ...(coverageCommand ? { coverageCommand } : {}),
      sonarSources,
      sonarTests,
      allowedPaths: Object.freeze([...entryPaths]),
      allowedRules: Object.freeze([...entryRules]),
      ...(maxMutateLines !== undefined ? { maxMutateLines } : {}),
      ...(priorRefusalKeys !== undefined ? { priorRefusalKeys } : {}),
    });
  });

  return Object.freeze(list);
}

function positiveNumber(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function fraction(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : fallback;
}

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Returns the SonarQube token: SONAR_TOKEN if set, otherwise the trimmed token file.
 * Never includes the token in an error message.
 * @param {{tokenFile: string}} config
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function readToken(config, env = process.env) {
  if (env.SONAR_TOKEN !== undefined) {
    if (!String(env.SONAR_TOKEN).trim()) {
      throw new Error('No SonarQube token: SONAR_TOKEN is empty');
    }
    return env.SONAR_TOKEN;
  }
  let contents;
  try {
    contents = readFileSync(config.tokenFile, 'utf8');
  } catch (err) {
    throw new Error(
      `No SonarQube token: SONAR_TOKEN is not set and the token file ${config.tokenFile} cannot be read (${err.code ?? 'error'})`,
    );
  }
  const token = contents.trim();
  if (!token) {
    throw new Error(`No SonarQube token: SONAR_TOKEN is not set and the token file ${config.tokenFile} is empty`);
  }
  return token;
}

const DENIED_EXACT_FILES = new Set([
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
]);

const DENIED_DIR_NAMES = new Set([
  'test',
  'tests',
  '__tests__',
  'spec',
]);

/**
 * Checks whether a file path is allowed for modification by Graveyard Shift.
 * @param {string} path
 * @param {{allowedPaths?: readonly string[]}} config
 * @returns {boolean}
 */
export function isPathAllowed(path, config) {
  if (typeof path !== 'string' || !path.trim()) return false;
  const norm = path.replace(/\\/g, '/');
  if (norm.startsWith('/')) return false;
  if (/^[a-zA-Z]:/.test(norm)) return false;
  const rawSegments = norm.split('/');
  if (rawSegments.includes('.') || rawSegments.includes('..')) return false;
  const parts = rawSegments.filter(Boolean);
  if (parts.length === 0) return false;

  if (parts[0] === '.github' || parts.includes('.github')) return false;

  const dirParts = parts.length > 1 ? parts.slice(0, -1) : [];
  for (const dir of dirParts) {
    if (DENIED_DIR_NAMES.has(dir)) return false;
  }

  const filename = parts[parts.length - 1];
  if (DENIED_EXACT_FILES.has(filename)) return false;
  if (/\.test\./i.test(filename) || /\.spec\./i.test(filename) || /\.config\./i.test(filename)) {
    return false;
  }
  if (/^\..*rc(\..*)?$/i.test(filename)) {
    return false;
  }

  const allowed = config?.allowedPaths ?? ['src/'];
  const isAllowed = allowed.some((prefix) => {
    const pNorm = prefix.replace(/\\/g, '/');
    const pPrefix = pNorm.endsWith('/') ? pNorm : `${pNorm}/`;
    return norm === pNorm || norm.startsWith(pPrefix);
  });

  return isAllowed;
}
