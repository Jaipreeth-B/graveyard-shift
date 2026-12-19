import { existsSync } from 'node:fs';
import { runCommand } from './exec.js';

export const HANDOVER_HEAD = 'night-shift/staging';
const GH_TIMEOUT_MS = 60000;

const skipped = (reason) => ({ url: null, action: 'skipped', reason });
const tail = (r) => (r.error ?? r.stderr ?? r.stdout ?? '').trim().split('\n').slice(-2).join(' ').slice(0, 300);

/**
 * Opens (or updates) the staging → main handover pull request on our own fork, never upstream, and never merges it.
 * Every gh call names the repo explicitly (--repo, or the repo in the API path). Never throws.
 * @param {{config: {openPr?: boolean, ghBin: string, targetRepo: string, targetMainBranch: string},
 *   reportPath: string, shiftId: string, gh?: Function}} args
 *   gh(bin, args, {timeoutMs}) -> Promise<{code, stdout, stderr, error?}> (default: runCommand).
 * @returns {Promise<{url: string|null, action: 'created'|'updated'|'skipped', reason?: string}>}
 */
export async function openHandoverPr({ config, reportPath, shiftId, gh = runCommand }) {
  try {
    if (config.openPr === false) return { ...skipped('turned off (OPEN_PR=0 or --no-pr)'), prs: [] };
    const bin = config.ghBin;
    if (gh === runCommand && !existsSync(bin)) return { ...skipped(`gh not found at ${bin}`), prs: [] };
    const call = (args) => gh(bin, args, { timeoutMs: GH_TIMEOUT_MS });

    const targets = config.targets && config.targets.length
      ? config.targets
      : [{ name: 'default', repo: config.targetRepo, mainBranch: config.targetMainBranch, stagingBranch: config.stagingBranch ?? HANDOVER_HEAD }];

    const prs = [];
    for (const t of targets) {
      const repo = t.repo;
      const base = t.mainBranch ?? 'master';
      const head = t.stagingBranch ?? HANDOVER_HEAD;
      if (!repo) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: 'no target repo configured' });
        continue;
      }

      const compare = await call(['api', `repos/${repo}/compare/${base}...${head}`, '--jq', '.ahead_by']);
      if (compare.code !== 0) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: `could not compare ${head} with ${base} on ${repo}: ${tail(compare)}` });
        continue;
      }
      const ahead = Number(String(compare.stdout).trim());
      if (!Number.isInteger(ahead)) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: `could not read how far ${head} is ahead of ${base}` });
        continue;
      }
      if (ahead === 0) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: `${head} has no commits ahead of ${base}; no pull request needed` });
        continue;
      }

      const owner = repo.split('/')[0];
      const list = await call([
        'api', `repos/${repo}/pulls?state=open&head=${owner}:${head}&base=${base}`,
      ]);
      if (list.code !== 0) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: `could not list pull requests on ${repo}: ${tail(list)}` });
        continue;
      }
      let open = [];
      try {
        open = JSON.parse(list.stdout || '[]');
      } catch {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: 'could not read the pull request list' });
        continue;
      }

      if (open.length) {
        const { number } = open[0];
        const url = open[0].html_url || open[0].url || null;
        const edit = await call(['api', '--method', 'PATCH', `repos/${repo}/pulls/${number}`, '-F', `body=@${reportPath}`]);
        if (edit.code !== 0) {
          prs.push({ target: t.name, repo, url, action: 'skipped', reason: `could not update pull request #${number}: ${tail(edit)}` });
          continue;
        }
        const comment = await call(['api', '--method', 'POST', `repos/${repo}/issues/${number}/comments`, '-f', `body=Night ${shiftId} added`]);
        if (comment.code !== 0) {
          prs.push({ target: t.name, repo, url, action: 'updated', reason: `body updated but comment failed: ${tail(comment)}` });
          continue;
        }
        prs.push({ target: t.name, repo, url, action: 'updated' });
        continue;
      }

      const create = await call([
        'pr', 'create', '--repo', repo, '--base', base, '--head', head,
        '--title', `Graveyard Shift: night of ${shiftId.slice(0, 10)}`, '--body-file', reportPath,
      ]);
      if (create.code !== 0) {
        prs.push({ target: t.name, repo, url: null, action: 'skipped', reason: `could not create the pull request on ${repo}: ${tail(create)}` });
        continue;
      }
      const url = String(create.stdout).trim().split('\n').findLast((l) => l.startsWith('http')) ?? null;
      prs.push({ target: t.name, repo, url, action: 'created' });
    }

    const primary = prs.find((r) => r.action === 'created' || r.action === 'updated') ?? prs[0] ?? skipped('no target PRs processed');
    return { url: primary.url ?? null, action: primary.action, reason: primary.reason, prs };
  } catch (err) {
    return { ...skipped(`handover failed: ${err?.message ?? err}`), prs: [] };
  }
}
