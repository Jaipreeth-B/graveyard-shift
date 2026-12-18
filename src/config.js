import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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
  return Object.freeze({
    sonarHost: env.SONAR_HOST || 'https://sonarcloud.io',
    sonarOrg: env.SONAR_ORG || 'mohanakrishna090033',
    targetProjectKey: env.TARGET_PROJECT_KEY || 'mohanakrishna090033_validator-night-shift',
    targetDir: env.TARGET_DIR || `${home}/ns-work/validator.js`,
    stagingBranch: env.STAGING_BRANCH || 'night-shift/staging',
    tokenFile: env.SONAR_TOKEN_FILE || `${home}/.config/night-shift/sonar-token`,
    runsDir: env.RUNS_DIR || join(REPO_ROOT, 'runs'),
    sonarMcpUrl: env.SONAR_MCP_URL || 'https://api.sonarcloud.io/mcp',
    allowedRules: Object.freeze(rules.length ? rules : ['javascript:S7773']),
    allowedPaths: Object.freeze(paths.length ? paths : ['src/']),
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
    tirionMaxRequests: positiveInt(env.TIRION_MAX_REQUESTS, 15),
    tirionTimeoutMs: positiveInt(env.TIRION_TIMEOUT_MS, 300000),
    maxChangedLines: positiveInt(env.MAX_CHANGED_LINES, 20),
    targetTestCommand: Object.freeze([...DEFAULT_TEST_COMMAND]),
    strykerConfigPath: env.STRYKER_CONFIG_PATH || join(REPO_ROOT, 'config', 'stryker.validator.json'),
    minMutationScore: fraction(env.MIN_MUTATION_SCORE, 0.8),
    pushStaging: env.PUSH_STAGING !== '0',
    maxMutateLines: positiveInt(env.MAX_MUTATE_LINES, 200),
    confirmOnStaging: env.CONFIRM_ON_STAGING !== '0',
    drillDir: env.DRILL_DIR || `${home}/ns-work/proving-ground`,
    drillProjectKey: env.DRILL_PROJECT_KEY || 'mohanakrishna090033_proving-ground',
    omegaBin: env.OMEGA_BIN || join(dirname(process.execPath), 'omega'),
    ghBin: env.GH_BIN || '/usr/bin/gh',
    targetRepo: env.TARGET_REPO || 'MohanaKrishna090033/validator.js',
    targetMainBranch: env.TARGET_MAIN_BRANCH || 'master',
    openPr: env.OPEN_PR !== '0',
  });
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
  if (env.SONAR_TOKEN) {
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
