import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { isPathAllowed, loadConfig, readToken } from '../src/config.js';
import { configForTarget } from '../src/shift/shift.js';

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
  assert.equal(c.tirionMaxRequests, 25);
  assert.equal(c.tirionTimeoutMs, 300000);
  assert.equal(c.maxChangedLines, 20);
  assert.deepEqual(c.targetTestCommand, [
    'node_modules/.bin/nyc', '--reporter=lcov', '--reporter=text-summary',
    'node_modules/.bin/mocha', '--require', '@babel/register', '--reporter', 'dot', '--recursive',
  ]);
  assert.match(c.strykerConfigPath, /config[\\/]stryker\.validator\.json$/);
  assert.equal(c.sonarSources, 'src');
  assert.equal(c.sonarTests, 'test');
  assert.equal(c.minMutationScore, 0.8);
  assert.equal(c.pushStaging, true);
  assert.equal(c.maxMutateLines, 200);
  assert.equal(c.confirmOnStaging, true);
  assert.equal(c.omegaBin, join(dirname(process.execPath), 'omega'));
  assert.equal(c.ghBin, '/usr/bin/gh');
  assert.equal(c.targetRepo, 'MohanaKrishna090033/validator.js');
  assert.equal(c.targetMainBranch, 'master');
  assert.equal(c.openPr, true);
  assert.equal(c.targets.length, 10);
  assert.equal(c.targets[0].key, 'mohanakrishna090033_validator-night-shift');
  assert.equal(c.targets[0].dir, '/home/x/ns-work/validator.js');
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
    targets: c.targets,
    maxTirionCalls: 150, commandTimeoutMs: 900000,
    tirionFallbackProfile: 'google', tirionFallbackModel: 'gemini-3.5-flash',
    fallbackBudgetUsd: 10, maxShiftUsd: 10,
    tirionBin: 't', gitBin: 'g', tirionModel: 'mo',
    tirionProviderProfile: 'p', tirionMaxRequests: 3, tirionTimeoutMs: 1000, maxChangedLines: 20,
    targetTestCommand: c.targetTestCommand, strykerConfigPath: 'sc', minMutationScore: 0.9, pushStaging: false,
    maxMutateLines: 50, confirmOnStaging: false, drillDir: 'dd', drillProjectKey: 'dk',
    omegaBin: 'ob', ghBin: 'gb', targetRepo: 'me/repo', targetMainBranch: 'main', openPr: false,
    sonarSources: 'src', sonarTests: 'test',
  });
  const d = loadConfig({ HOME: '/home/x' });
  assert.equal(d.drillDir, '/home/x/ns-work/proving-ground');
  assert.equal(d.drillProjectKey, 'mohanakrishna090033_proving-ground');
  assert.equal(loadConfig({ MAX_MUTATE_LINES: '-3' }).maxMutateLines, 200);
  assert.equal(loadConfig({ MIN_MUTATION_SCORE: '2' }).minMutationScore, 0.8);
  assert.equal(loadConfig({ MIN_MUTATION_SCORE: '0' }).minMutationScore, 0);
});

test('TARGETS_JSON inline array and file path both parse', async () => {
  const inline = JSON.stringify([
    { dir: '/tmp/target1' },
    { dir: '/tmp/target2', key: 'custom-key', stagingBranch: 'b2', testCommand: ['npm', 'test'] },
  ]);
  const c1 = loadConfig({ TARGETS_JSON: inline });
  assert.equal(c1.targets.length, 2);
  assert.equal(c1.targets[0].dir, '/tmp/target1');
  assert.equal(c1.targets[0].name, 'target1');
  assert.equal(c1.targets[0].key, 'mohanakrishna090033_target1-night-shift');
  assert.equal(c1.targets[1].key, 'custom-key');
  assert.equal(c1.targets[1].stagingBranch, 'b2');
  assert.deepEqual(c1.targets[1].testCommand, ['npm', 'test']);

  const dir = await mkdtemp(join(tmpdir(), 'gs-targets-'));
  try {
    const file = join(dir, 'targets.json');
    await writeFile(file, JSON.stringify([{ dir: '/tmp/target3' }]));
    const c2 = loadConfig({ TARGETS_JSON: file });
    assert.equal(c2.targets.length, 1);
    assert.equal(c2.targets[0].name, 'target3');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('unset TARGETS_JSON uses config/targets.json if present', () => {
  const c = loadConfig({ HOME: '/home/x' });
  assert.equal(c.targets.length, 10);
  assert.equal(c.targets[0].key, c.targetProjectKey);
  assert.equal(c.targets[0].dir, c.targetDir);
  assert.equal(c.targets[0].stagingBranch, c.stagingBranch);
  assert.equal(c.targets[0].repo, c.targetRepo);
  assert.equal(c.targets[0].mainBranch, c.targetMainBranch);
  assert.equal(c.targets[0].strykerConfigPath, c.strykerConfigPath);
  assert.deepEqual(c.targets[0].testCommand, c.targetTestCommand);
  assert.deepEqual(c.targets[0].allowedPaths, c.allowedPaths);
  assert.deepEqual(c.targets[0].allowedRules, c.allowedRules);
});

test('unset TARGETS_JSON falls back to single-target default if config/targets.json does not exist', () => {
  const c = loadConfig({ HOME: '/home/x', DEFAULT_TARGETS_PATH: '/nonexistent/targets.json' });
  assert.equal(c.targets.length, 1);
  assert.equal(c.targets[0].key, c.targetProjectKey);
  assert.equal(c.targets[0].dir, c.targetDir);
  assert.equal(c.targets[0].stagingBranch, c.stagingBranch);
  assert.equal(c.targets[0].repo, c.targetRepo);
  assert.equal(c.targets[0].mainBranch, c.targetMainBranch);
  assert.equal(c.targets[0].strykerConfigPath, c.strykerConfigPath);
  assert.deepEqual(c.targets[0].testCommand, c.targetTestCommand);
  assert.deepEqual(c.targets[0].allowedPaths, c.allowedPaths);
  assert.deepEqual(c.targets[0].allowedRules, c.allowedRules);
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
    await writeFile(tokenFile, '  file-tok\n');
    assert.throws(() => readToken({ tokenFile }, { SONAR_TOKEN: '   ' }), /SONAR_TOKEN is empty/);
    await writeFile(tokenFile, '   \n');
    assert.throws(() => readToken({ tokenFile }, {}), /empty/);
    await writeFile(tokenFile, '  file-tok\n');
    assert.equal(readToken({ tokenFile }, {}), 'file-tok');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('targets file wires opentype.js and exceljs with custom allowedPaths and per-target maxMutateLines', () => {
  const targetsFile = join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'targets.json');
  const c = loadConfig({ TARGETS_JSON: targetsFile, HOME: '/home/x' });
  const byName = Object.fromEntries(c.targets.map((t) => [t.name, t]));

  assert.deepEqual(c.targets.map((t) => t.name), ['validator.js', 'opentype.js', 'exceljs', 'dayjs', 'mathjs', 'PapaParse', 'moment', 'luxon', 'formulajs', 'geodesy']);

  const opentype = byName['opentype.js'];
  assert.equal(opentype.dir, '/home/x/ns-work/opentype.js');
  assert.equal(opentype.key, 'mohanakrishna090033_opentype-night-shift');
  assert.equal(opentype.repo, 'MohanaKrishna090033/opentype.js');
  assert.equal(opentype.stagingBranch, 'night-shift/staging');
  assert.equal(opentype.mainBranch, 'master');
  assert.equal(opentype.strykerConfigPath.endsWith('config/stryker.opentype.json'), true);
  assert.deepEqual(opentype.testCommand, ['node_modules/.bin/mocha', '--recursive', '--ignore', 'test/dist.spec.mjs']);
  assert.equal(opentype.sonarSources, 'src');
  assert.equal(opentype.sonarTests, 'test');
  assert.deepEqual(opentype.allowedPaths, ['src/']);

  assert.equal(isPathAllowed('src/tables/name.mjs', opentype), true);
  assert.equal(isPathAllowed('test/font.spec.mjs', opentype), false);

  const exceljs = byName.exceljs;
  assert.equal(exceljs.sonarSources, 'lib');
  assert.equal(exceljs.sonarTests, 'spec');
  assert.equal(exceljs.key, 'mohanakrishna090033_exceljs-night-shift');
  assert.equal(exceljs.repo, 'MohanaKrishna090033/exceljs');
  assert.equal(exceljs.stagingBranch, 'night-shift/staging');
  assert.equal(exceljs.mainBranch, 'master');
  assert.equal(exceljs.strykerConfigPath.endsWith('config/stryker.exceljs.json'), true);
  assert.deepEqual(exceljs.allowedPaths, ['lib/']);
  assert.deepEqual(exceljs.testCommand, ['node_modules/.bin/mocha', '--require', 'spec/config/setup', '--require', 'spec/config/setup-unit', 'spec/unit', 'spec/integration', '--recursive']);
  assert.equal(exceljs.maxMutateLines, 300);

  const excelCfg = configForTarget(c, exceljs);
  assert.equal(excelCfg.maxMutateLines, 300);

  const opentypeCfg = configForTarget(c, opentype);
  assert.equal(opentypeCfg.maxMutateLines, 200);

  assert.equal(isPathAllowed('lib/utils/utils.js', exceljs), true);
  assert.equal(isPathAllowed('lib/doc/worksheet.js', exceljs), true);
  assert.equal(isPathAllowed('lib/utils/utils.spec.js', exceljs), false);
  assert.equal(isPathAllowed('lib/utils/utils.test.js', exceljs), false);
  assert.equal(isPathAllowed('lib/utils/utils.config.js', exceljs), false);
  assert.equal(isPathAllowed('lib/spec/helper.js', exceljs), false);
  assert.equal(isPathAllowed('spec/unit/utils/utils.spec.js', exceljs), false);

  const luxon = byName.luxon;
  assert.equal(luxon.dir, '/home/x/ns-work/luxon');
  assert.equal(luxon.key, 'mohanakrishna090033_luxon-night-shift');
  assert.equal(luxon.repo, 'MohanaKrishna090033/luxon');
  assert.equal(luxon.stagingBranch, 'night-shift/staging');
  assert.equal(luxon.mainBranch, 'master');
  assert.equal(luxon.strykerConfigPath.endsWith('config/stryker.luxon.json'), true);
  assert.deepEqual(luxon.testCommand, ['env', 'TZ=America/New_York', 'node_modules/.bin/jest', '--ci']);
  assert.deepEqual(luxon.allowedPaths, ['src/']);
  assert.deepEqual(luxon.allowedRules, ['javascript:S7773']);
  assert.equal(isPathAllowed('src/datetime.js', luxon), true);
  assert.equal(isPathAllowed('test/datetime/create.test.js', luxon), false);

  const formulajs = byName.formulajs;
  assert.equal(formulajs.dir, '/home/x/ns-work/formulajs');
  assert.equal(formulajs.key, 'mohanakrishna090033_formulajs-night-shift');
  assert.equal(formulajs.repo, 'MohanaKrishna090033/formulajs');
  assert.equal(formulajs.stagingBranch, 'night-shift/staging');
  assert.equal(formulajs.mainBranch, 'master');
  assert.equal(formulajs.strykerConfigPath.endsWith('config/stryker.formulajs.cjs'), true);
  assert.deepEqual(formulajs.testCommand, ['node_modules/.bin/mocha', '--recursive']);
  assert.deepEqual(formulajs.coverageCommand, ['node_modules/.bin/c8', '--reporter=lcovonly', '--include', 'src/**', 'node_modules/.bin/mocha', '--recursive']);
  assert.equal(formulajs.sonarSources, 'src');
  assert.equal(formulajs.sonarTests, 'test');
  assert.deepEqual(formulajs.allowedPaths, ['src/']);
  assert.deepEqual(formulajs.allowedRules, ['javascript:S7773']);
  assert.equal(isPathAllowed('src/index.js', formulajs), true);
  assert.equal(isPathAllowed('test/index.test.js', formulajs), false);

  const geodesy = byName.geodesy;
  assert.equal(geodesy.dir, '/home/x/ns-work/geodesy');
  assert.equal(geodesy.key, 'mohanakrishna090033_geodesy-night-shift');
  assert.equal(geodesy.repo, 'MohanaKrishna090033/geodesy');
  assert.equal(geodesy.stagingBranch, 'night-shift/staging');
  assert.equal(geodesy.mainBranch, 'master');
  assert.equal(geodesy.strykerConfigPath.endsWith('config/stryker.geodesy.cjs'), true);
  assert.deepEqual(geodesy.testCommand, ['node_modules/.bin/mocha', '--exit', 'test/*.js']);
  assert.deepEqual(geodesy.coverageCommand, ['node_modules/.bin/c8', '--reporter=lcovonly', '--include', '*.js', 'node_modules/.bin/mocha', '--exit', 'test/*.js']);
  assert.equal(geodesy.sonarTests, 'test');
  assert.deepEqual(geodesy.allowedPaths, geodesy.sonarSources.split(','));
  assert.deepEqual(geodesy.allowedRules, ['javascript:S7773']);
  assert.equal(isPathAllowed('dms.js', geodesy), true);
  assert.equal(isPathAllowed('test/dms-tests.js', geodesy), false);
  assert.equal(isPathAllowed('package.json', geodesy), false);

  assert.equal(isPathAllowed('src/index.js', exceljs), false);
  assert.equal(isPathAllowed('package.json', exceljs), false);

  assert.deepEqual(byName['validator.js'].allowedPaths, ['src/']);
  assert.equal(byName['validator.js'].sonarSources, 'src');
  assert.equal(byName['validator.js'].sonarTests, 'test');
  assert.equal(isPathAllowed('src/utils/foo.js', byName['validator.js']), true);
  assert.equal(isPathAllowed('lib/utils/utils.js', byName['validator.js']), false);

  assert.deepEqual(byName.dayjs.allowedPaths, ['src/']);
  assert.equal(isPathAllowed('src/index.js', byName.dayjs), true);
  assert.equal(isPathAllowed('lib/utils/utils.js', byName.dayjs), false);
  assert.deepEqual(byName.dayjs.coverageCommand, [
    'node_modules/.bin/jest',
    '--coverage',
    '--coverageReporters=lcov',
  ]);

  const mathjs = byName.mathjs;
  assert.equal(mathjs.dir, '/home/x/ns-work/mathjs');
  assert.equal(mathjs.key, 'mohanakrishna090033_mathjs-night-shift');
  assert.equal(mathjs.repo, 'MohanaKrishna090033/mathjs');
  assert.equal(mathjs.stagingBranch, 'night-shift/staging');
  assert.equal(mathjs.mainBranch, 'develop');
  assert.equal(mathjs.strykerConfigPath.endsWith('config/stryker.mathjs.cjs'), true);
  assert.deepEqual(mathjs.testCommand, ['node_modules/.bin/mocha', 'test/unit-tests', '--recursive']);
  assert.equal(mathjs.sonarSources, 'src');
  assert.equal(mathjs.sonarTests, 'test');
  assert.deepEqual(mathjs.allowedPaths, ['src/']);
  assert.equal(mathjs.maxMutateLines, 120);
  assert.deepEqual(mathjs.priorRefusalKeys, ['AaKNymFBi3wRhyAgsw_z', 'AaKNymH9i3wRhyAgsw_6']);
  assert.deepEqual(configForTarget(c, mathjs).priorRefusalKeys, mathjs.priorRefusalKeys);
  assert.equal(byName.dayjs.priorRefusalKeys, undefined);
});

test('mathjs Stryker config uses the pinned local Mocha runner plugin', () => {
  const require = createRequire(import.meta.url);
  const configPath = new URL('../config/stryker.mathjs.cjs', import.meta.url);
  const stryker = require(fileURLToPath(configPath));
  assert.equal(stryker.testRunner, 'mocha');
  assert.deepEqual(stryker.mochaOptions.spec, ['test/unit-tests/**/*.test.js']);
  assert.equal(stryker.coverageAnalysis, 'perTest');
  assert.equal(stryker.concurrency, 2);
  assert.equal(stryker.timeoutMS, 60000);
  assert.equal(stryker.disableTypeChecks, false);
  assert.equal(stryker.plugins.length, 1);
  assert.match(stryker.plugins[0], /tools[\\/]math-mutation[\\/]node_modules[\\/]@stryker-mutator[\\/]mocha-runner[\\/]dist[\\/]src[\\/]index\.js$/);
});

test('formulajs Stryker config uses the Mocha runner and per-test coverage', () => {
  const require = createRequire(import.meta.url);
  const configPath = new URL('../config/stryker.formulajs.cjs', import.meta.url);
  const stryker = require(fileURLToPath(configPath));
  assert.equal(stryker.testRunner, 'mocha');
  assert.equal(stryker.coverageAnalysis, 'perTest');
  assert.deepEqual(stryker.mochaOptions.spec, ['test/**/*.js']);
});

test('geodesy Stryker config uses the Mocha runner and per-test coverage', () => {
  const require = createRequire(import.meta.url);
  const configPath = new URL('../config/stryker.geodesy.cjs', import.meta.url);
  const stryker = require(fileURLToPath(configPath));
  assert.equal(stryker.testRunner, 'mocha');
  assert.equal(stryker.coverageAnalysis, 'perTest');
  assert.deepEqual(stryker.mochaOptions.spec, ['test/*.js']);
});

test('TARGETS_JSON entry without sonarSources/sonarTests defaults to src/test', () => {
  const inline = JSON.stringify([{ dir: '/home/x/target' }]);
  const c = loadConfig({ TARGETS_JSON: inline, HOME: '/home/x' });
  assert.equal(c.targets[0].sonarSources, 'src');
  assert.equal(c.targets[0].sonarTests, 'test');
});

test('TARGETS_JSON strykerConfigPath resolves relative paths against crew repo root, expands home, keeps absolute', () => {
  const inline = JSON.stringify([
    { dir: '/home/x/ns-work/dayjs', strykerConfigPath: 'config/stryker.dayjs.json' },
    { dir: '/home/x/ns-work/abs', strykerConfigPath: '/abs/path/stryker.json' },
    { dir: '/home/x/ns-work/home', strykerConfigPath: '~/custom/stryker.json' },
  ]);
  const c = loadConfig({ TARGETS_JSON: inline, HOME: '/home/x' });
  const [tRelative, tAbs, tHome] = c.targets;

  assert.equal(isAbsolute(tRelative.strykerConfigPath), true);
  assert.equal(tRelative.strykerConfigPath.endsWith(join('config', 'stryker.dayjs.json')), true);
  assert.equal(tRelative.strykerConfigPath.includes('/ns-work/dayjs'), false);

  assert.equal(tAbs.strykerConfigPath, '/abs/path/stryker.json');
  assert.equal(tHome.strykerConfigPath, '/home/x/custom/stryker.json');
});

test('config/stryker.exceljs.json includes integration tests in mochaOptions.spec', () => {
  const configPath = new URL('../config/stryker.exceljs.json', import.meta.url);
  const stryker = JSON.parse(readFileSync(configPath, 'utf8'));
  assert.deepEqual(stryker.mochaOptions.spec, ['spec/unit/**/*.js', 'spec/integration/**/*.js']);
  assert.equal(stryker.mochaOptions.require.includes('spec/config/setup'), true);
  assert.equal(stryker.mochaOptions.require.includes('spec/config/setup-unit'), true);
});
