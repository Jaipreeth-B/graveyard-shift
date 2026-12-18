import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isPathAllowed, loadConfig, readToken } from '../src/config.js';

test('loadConfig() applies defaults and freezes', () => {
  const c = loadConfig({ HOME: '/home/x' });
  assert.equal(c.sonarHost, 'https://sonarcloud.io');
  assert.equal(c.sonarOrg, 'mohanakrishna090033');
  assert.equal(c.targetProjectKey, 'mohanakrishna090033_validator-night-shift');
  assert.equal(c.targetDir, '/home/x/ns-work/validator.js');
  assert.equal(c.stagingBranch, 'night-shift/staging');
  assert.equal(c.tokenFile, '/home/x/.config/night-shift/sonar-token');
  assert.match(c.runsDir, /runs$/);
  assert.equal(c.sonarMcpUrl, 'https://api.sonarcloud.io/mcp');
  assert.deepEqual(c.allowedRules, ['javascript:S7773']);
  assert.deepEqual(c.allowedPaths, ['src/']);
  assert.equal(c.maxTirionCalls, 150);
  assert.equal(c.commandTimeoutMs, 900000);
  assert.equal(c.tirionFallbackProfile, 'google');
  assert.equal(c.tirionFallbackModel, 'gemini-3.5-flash');
  assert.equal(c.fallbackBudgetUsd, 10);
  assert.equal(c.maxShiftUsd, 10);
  assert.equal(c.tirionBin, '/home/x/.local/bin/tirion');
  assert.equal(c.gitBin, '/usr/bin/git');
  assert.equal(c.tirionModel, 'claude-opus-5-5');
  assert.equal(c.tirionProviderProfile, 'claude_code');
  assert.equal(c.tirionMaxRequests, 15);
  assert.equal(c.tirionTimeoutMs, 300000);
  assert.equal(c.maxChangedLines, 20);
  assert.deepEqual(c.targetTestCommand, [
    'node_modules/.bin/nyc', '--reporter=lcov', '--reporter=text-summary',
    'node_modules/.bin/mocha', '--require', '@babel/register', '--reporter', 'dot', '--recursive',
  ]);
  assert.match(c.strykerConfigPath, /config[\\/]stryker\.validator\.json$/);
  assert.equal(c.minMutationScore, 0.8);
  assert.equal(c.pushStaging, true);
  assert.equal(c.maxMutateLines, 200);
  assert.equal(c.confirmOnStaging, true);
  assert.equal(c.omegaBin, join(dirname(process.execPath), 'omega'));
  assert.equal(c.ghBin, '/usr/bin/gh');
  assert.equal(c.targetRepo, 'MohanaKrishna090033/validator.js');
  assert.equal(c.targetMainBranch, 'master');
  assert.equal(c.openPr, true);
  assert.ok(Object.isFrozen(c));
});

test('loadConfig() honours overrides', () => {
  const c = loadConfig({
    SONAR_HOST: 'h', SONAR_ORG: 'o', TARGET_PROJECT_KEY: 'k', TARGET_DIR: 'd',
    STAGING_BRANCH: 's', SONAR_TOKEN_FILE: 'f', RUNS_DIR: 'r',
    SONAR_MCP_URL: 'm', ALLOWED_RULES: ' js:S1, js:S2 ,', TIRION_BIN: 't', GIT_BIN: 'g', TIRION_MODEL: 'mo',
    TIRION_BUILD_PROVIDER_PROFILE: 'p', TIRION_MAX_REQUESTS: '3', TIRION_TIMEOUT_MS: '1000',
    MAX_CHANGED_LINES: 'nope', STRYKER_CONFIG_PATH: 'sc', MIN_MUTATION_SCORE: '0.9', PUSH_STAGING: '0',
    MAX_MUTATE_LINES: '50', CONFIRM_ON_STAGING: '0', DRILL_DIR: 'dd', DRILL_PROJECT_KEY: 'dk',
    OMEGA_BIN: 'ob', GH_BIN: 'gb', TARGET_REPO: 'me/repo', TARGET_MAIN_BRANCH: 'main', OPEN_PR: '0',
  });
  assert.deepEqual({ ...c }, {
    sonarHost: 'h', sonarOrg: 'o', targetProjectKey: 'k', targetDir: 'd',
    stagingBranch: 's', tokenFile: 'f', runsDir: 'r',
    sonarMcpUrl: 'm', allowedRules: ['js:S1', 'js:S2'], allowedPaths: ['src/'],
    maxTirionCalls: 150, commandTimeoutMs: 900000,
    tirionFallbackProfile: 'google', tirionFallbackModel: 'gemini-3.5-flash',
    fallbackBudgetUsd: 10, maxShiftUsd: 10,
    tirionBin: 't', gitBin: 'g', tirionModel: 'mo',
    tirionProviderProfile: 'p', tirionMaxRequests: 3, tirionTimeoutMs: 1000, maxChangedLines: 20,
    targetTestCommand: c.targetTestCommand, strykerConfigPath: 'sc', minMutationScore: 0.9, pushStaging: false,
    maxMutateLines: 50, confirmOnStaging: false, drillDir: 'dd', drillProjectKey: 'dk',
    omegaBin: 'ob', ghBin: 'gb', targetRepo: 'me/repo', targetMainBranch: 'main', openPr: false,
  });
  const d = loadConfig({ HOME: '/home/x' });
  assert.equal(d.drillDir, '/home/x/ns-work/proving-ground');
  assert.equal(d.drillProjectKey, 'mohanakrishna090033_proving-ground');
  assert.equal(loadConfig({ MAX_MUTATE_LINES: '-3' }).maxMutateLines, 200);
  assert.equal(loadConfig({ MIN_MUTATION_SCORE: '2' }).minMutationScore, 0.8);
  assert.equal(loadConfig({ MIN_MUTATION_SCORE: '0' }).minMutationScore, 0);
});

test('isPathAllowed checks allowed src file vs denied files and dirs', () => {
  const config = { allowedPaths: ['src/'] };
  assert.equal(isPathAllowed('src/utils/foo.js', config), true);
  assert.equal(isPathAllowed('src/test/foo.js', config), false);
  assert.equal(isPathAllowed('src/tests/bar.js', config), false);
  assert.equal(isPathAllowed('src/__tests__/bar.js', config), false);
  assert.equal(isPathAllowed('src/spec/bar.js', config), false);
  assert.equal(isPathAllowed('src/foo.test.js', config), false);
  assert.equal(isPathAllowed('src/foo.spec.js', config), false);
  assert.equal(isPathAllowed('package.json', config), false);
  assert.equal(isPathAllowed('.eslintrc', config), false);
  assert.equal(isPathAllowed('.github/workflows/ci.yml', config), false);
  assert.equal(isPathAllowed('lib/foo.js', config), false);
  // Path traversal & invalid paths:
  assert.equal(isPathAllowed('../src/foo.js', config), false);
  assert.equal(isPathAllowed('src/../foo.js', config), false);
  assert.equal(isPathAllowed('src/./foo.js', config), false);
  assert.equal(isPathAllowed('/src/foo.js', config), false);
  assert.equal(isPathAllowed('C:/src/foo.js', config), false);
  assert.equal(isPathAllowed('C:\\src\\foo.js', config), false);
});

test('readToken() prefers SONAR_TOKEN, then the trimmed file, else throws', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gs-cfg-'));
  try {
    const tokenFile = join(dir, 'tok');
    assert.equal(readToken({ tokenFile }, { SONAR_TOKEN: 'env-tok' }), 'env-tok');
    assert.throws(() => readToken({ tokenFile }, {}), /No SonarQube token/);
    await writeFile(tokenFile, '   \n');
    assert.throws(() => readToken({ tokenFile }, {}), /empty/);
    await writeFile(tokenFile, '  file-tok\n');
    assert.equal(readToken({ tokenFile }, {}), 'file-tok');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
