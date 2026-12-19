import { join } from 'node:path';

/**
 * Ensures repository dependencies are installed in node_modules when missing.
 * @param {{ repoRoot: string, exists: Function, runNpm: Function, log?: Function }} options
 * @returns {{ installed: boolean }}
 */
export function ensureRepoDeps({ repoRoot, exists, runNpm, log = () => {} }) {
  if (exists(join(repoRoot, 'node_modules', '@future-agi', 'omega-core'))) {
    return { installed: false };
  }
  log('Installing repo dependencies (npm install)...');
  runNpm(['install', '--prefer-offline', '--no-audit', '--no-fund'], repoRoot);
  return { installed: true };
}
