import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Builds the crew configuration from environment variables.
 * @param {Record<string, string | undefined>} [env]
 * @returns {Readonly<{sonarHost: string, sonarOrg: string, targetProjectKey: string,
 *   targetDir: string, stagingBranch: string, tokenFile: string, runsDir: string}>}
 */
export function loadConfig(env = process.env) {
  const home = env.HOME || homedir();
  return Object.freeze({
    sonarHost: env.SONAR_HOST || 'https://sonarcloud.io',
    sonarOrg: env.SONAR_ORG || 'mohanakrishna090033',
    targetProjectKey: env.TARGET_PROJECT_KEY || 'mohanakrishna090033_validator-night-shift',
    targetDir: env.TARGET_DIR || `${home}/ns-work/validator.js`,
    stagingBranch: env.STAGING_BRANCH || 'night-shift/staging',
    tokenFile: env.SONAR_TOKEN_FILE || `${home}/.config/night-shift/sonar-token`,
    runsDir: env.RUNS_DIR || join(REPO_ROOT, 'runs'),
  });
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
