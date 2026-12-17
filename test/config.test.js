import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, readToken } from '../src/config.js';

test('loadConfig() applies defaults and freezes', () => {
  const c = loadConfig({ HOME: '/home/x' });
  assert.equal(c.sonarHost, 'https://sonarcloud.io');
  assert.equal(c.sonarOrg, 'mohanakrishna090033');
  assert.equal(c.targetProjectKey, 'mohanakrishna090033_validator-night-shift');
  assert.equal(c.targetDir, '/home/x/ns-work/validator.js');
  assert.equal(c.stagingBranch, 'night-shift/staging');
  assert.equal(c.tokenFile, '/home/x/.config/night-shift/sonar-token');
  assert.match(c.runsDir, /runs$/);
  assert.ok(Object.isFrozen(c));
});

test('loadConfig() honours overrides', () => {
  const c = loadConfig({
    SONAR_HOST: 'h', SONAR_ORG: 'o', TARGET_PROJECT_KEY: 'k', TARGET_DIR: 'd',
    STAGING_BRANCH: 's', SONAR_TOKEN_FILE: 'f', RUNS_DIR: 'r',
  });
  assert.deepEqual({ ...c }, {
    sonarHost: 'h', sonarOrg: 'o', targetProjectKey: 'k', targetDir: 'd',
    stagingBranch: 's', tokenFile: 'f', runsDir: 'r',
  });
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
