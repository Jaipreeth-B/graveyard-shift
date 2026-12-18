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
    if (config.openPr === false) return skipped('turned off (OPEN_PR=0 or --no-pr)');
    const bin = config.ghBin;
    const repo = config.targetRepo;
    const base = config.targetMainBranch;
    if (!repo) return skipped('no target repo configured');
    if (gh === runCommand && !existsSync(bin)) return skipped(`gh not found at ${bin}`);
    const call = (args) => gh(bin, args, { timeoutMs: GH_TIMEOUT_MS });

    const compare = await call(['api', `repos/${repo}/compare/${base}...${HANDOVER_HEAD}`, '--jq', '.ahead_by']);
    if (compare.code !== 0) return skipped(`could not compare ${HANDOVER_HEAD} with ${base} on ${repo}: ${tail(compare)}`);
    const ahead = Number(String(compare.stdout).trim());
    if (!Number.isInteger(ahead)) return skipped(`could not read how far ${HANDOVER_HEAD} is ahead of ${base}`);
    if (ahead === 0) return skipped(`${HANDOVER_HEAD} has no commits ahead of ${base}; no pull request needed`);

    const owner = repo.split('/')[0];
    const list = await call([
      'api', `repos/${repo}/pulls?state=open&head=${owner}:${HANDOVER_HEAD}&base=${base}`,
    ]);
    if (list.code !== 0) return skipped(`could not list pull requests on ${repo}: ${tail(list)}`);
    let open = [];
    try {
      open = JSON.parse(list.stdout || '[]');
    } catch {
      return skipped('could not read the pull request list');
    }

    if (open.length) {
      const { number } = open[0];
      const url = open[0].html_url || open[0].url || null;
      const edit = await call(['api', '--method', 'PATCH', `repos/${repo}/pulls/${number}`, '-F', `body=@${reportPath}`]);
      if (edit.code !== 0) return { url, action: 'skipped', reason: `could not update pull request #${number}: ${tail(edit)}` };
      const comment = await call(['api', '--method', 'POST', `repos/${repo}/issues/${number}/comments`, '-f', `body=Night ${shiftId} added`]);
      if (comment.code !== 0) return { url, action: 'updated', reason: `body updated but comment failed: ${tail(comment)}` };
      return { url, action: 'updated' };
    }

    const create = await call([
      'pr', 'create', '--repo', repo, '--base', base, '--head', HANDOVER_HEAD,
      '--title', `Graveyard Shift: night of ${shiftId.slice(0, 10)}`, '--body-file', reportPath,
    ]);
    if (create.code !== 0) return skipped(`could not create the pull request on ${repo}: ${tail(create)}`);
    const url = String(create.stdout).trim().split('\n').findLast((l) => l.startsWith('http')) ?? null;
    return { url, action: 'created' };
  } catch (err) {
    return skipped(`handover failed: ${err?.message ?? err}`);
  }
}
