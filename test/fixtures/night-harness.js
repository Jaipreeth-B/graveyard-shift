import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../../src/config.js';
import * as S from '../../src/crew/surgeon.js';
import * as P from '../../src/crew/prover.js';
import { runShift } from '../../src/shift/shift.js';
import { runOneFix } from '../../src/workflow/one-fix.js';

export const g = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
export function target(root, name, files = 6) {
  const bare = join(root, `${name}.git`), dir = join(root, name);
  mkdirSync(dir, { recursive: true }); execFileSync('git', ['init', '-q', '--bare', bare]);
  g(dir, 'init', '-q', '-b', 'master'); g(dir, 'config', 'user.name', 'a'); g(dir, 'config', 'user.email', 'a@b.invalid');
  mkdirSync(join(dir, 'src')); writeFileSync(join(dir, '.gitignore'), 'reports\n');
  for (let i = 1; i <= files; i++) writeFileSync(join(dir, 'src', `f${i}.js`), 'export function f(s) {\n  return parseInt(s, 10);\n}\n');
  g(dir, 'add', '.'); g(dir, 'commit', '-qm', 'base'); g(dir, 'checkout', '-q', '-b', 'night-shift/staging');
  g(dir, 'remote', 'add', 'origin', bare); g(dir, 'push', '-q', 'origin', 'master', 'night-shift/staging');
  return { dir, bare, entry: { dir, name, key: `k_${name}`, repo: `x/${name}`, stagingBranch: 'night-shift/staging', mainBranch: 'master', testCommand: ['true'], allowedPaths: ['src/'], strykerConfigPath: '/dev/null' } };
}
export const ok = (dir) => async ({ task }) => { const file = /File: (.*)/.exec(task)[1]; const p = join(dir, file); writeFileSync(p, readFileSync(p, 'utf8').replace('return parseInt', 'return Number.parseInt')); return { exitCode: 0, status: 'succeeded', durationMs: 1, stderr: '', stdout: JSON.stringify({ outcome: { status: 'completed' }, usage: { turn: { estimated_usd_micros: 10000 } } }) }; };
export const bad = (json, stderr = '', exitCode = 1) => async () => ({ exitCode, status: 'failed', durationMs: 1, stderr, stdout: JSON.stringify({ usage: { turn: { estimated_usd_micros: 10000 } }, ...json }) });
export function world(names, { env = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gsaudit-')); const targets = Object.fromEntries(names.map((n) => [n, target(root, n)])); const runsDir = join(root, 'runs'); mkdirSync(runsDir);
  const config = { ...loadConfig({ HOME: root, PATH: process.env.PATH, RUNS_DIR: runsDir, TARGETS_JSON: JSON.stringify(names.map((n) => targets[n].entry)), TIRION_BUILD_PROVIDER_PROFILE: 'openai-codex', TIRION_MODEL: 'luna', TIRION_FALLBACK_PROFILE: 'openai-codex', TIRION_FALLBACK_MODEL: 'luna', OPEN_PR: '0', ...env }) };
  config.memoryRunsDir = runsDir;
  const calls = []; const runners = {};
  const issuesOf = (dir, branch) => { const out = []; for (const f of readdirSync(join(dir, 'src')).sort()) { let text; try { text = g(dir, 'show', `${branch}:src/${f}`); } catch { continue; } text.split('\n').forEach((line, i) => { if (/[^.]parseInt/.test(line)) out.push({ key: `KEY${dir.split('/').pop()}_${f}`.padEnd(12, '_'), rule: 'javascript:S7773', file: `src/${f}`, line: i + 1, message: 'Prefer Number.parseInt', status: 'OPEN', tags: [] }); }); } return out; };
  const dirOf = (key) => targets[key.replace(/^k_/, '')].dir;
  const sonar = { comments: [], async searchIssues({ projectKey, branch }) { return issuesOf(dirOf(projectKey), branch); }, async waitForCeTask(id) { return { id, status: 'SUCCESS', analysisId: `an-${id}` }; }, async qualityGate() { return { status: 'OK' }; }, async getIssue() { return { tags: [] }; }, async addComment(k, t) { sonar.comments.push([k, t]); }, async setTags() {}, async deleteBranch() {} };
  const scan = async (opts) => ({ ok: true, exitCode: 0, ceTaskId: `ce-${Math.random()}`, seconds: 0, opts });
  const exec = async (cmd, args, opts) => { if (/stryker/.test(cmd)) { const file = args[args.indexOf('--mutate') + 1].split(':')[0]; mkdirSync(join(opts.cwd, 'reports'), { recursive: true }); writeFileSync(join(opts.cwd, 'reports/mutation.json'), JSON.stringify({ files: { [file]: { mutants: [{ id: '1', status: 'Killed', location: { start: { line: 2, column: 1 }, end: { line: 2, column: 9 } } }] } } })); return { code: 0, stdout: '', stderr: '', seconds: 1 }; } return P.spawnExec(cmd, args, opts); };
  const deps = { token: 'tok', sonarClient: sonar, report: false, scan, exec, scout: async ({ config: c, exclude }) => { const list = issuesOf(c.targetDir, 'night-shift/staging').filter((i) => !exclude.includes(i.key)); return { issue: list[0] ?? null, source: 'mcp', candidates: list.length, totalChecked: list.length }; }, surgeon: (a) => { const n = a.config.targetDir.split('/').pop(); return S.surgeon({ ...a, runner: { run: async (x) => { calls.push(`${n}:${a.issue?.file ?? 'drill'}`); return (runners[n]?.(calls.length) ?? ok(a.config.targetDir))(x); } } }); }, prove: (a) => P.prove({ ...a, exec, scan }), land: (a) => P.land({ ...a, scan }) };
  return { root, targets, config, deps, sonar, scan, exec, calls, runners, runsDir, cleanup: () => rmSync(root, { recursive: true, force: true }), opts: { hours: 1, stagingScan: false, drill: 'off' }, runShift, runOneFix };
}
