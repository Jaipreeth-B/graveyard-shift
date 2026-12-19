import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCommand } from './exec.js';
import { defaultGit } from '../crew/surgeon.js';
import { renderTargetReport, truncateReportBody } from './render.js';

export const HANDOVER_HEAD = 'night-shift/staging';
const GH_TIMEOUT_MS = 60000;

const skipped = (reason) => ({ url: null, action: 'skipped', reason });
const tail = (r) => (r.error ?? r.stderr ?? r.stdout ?? '').trim().split('\n').slice(-2).join(' ').slice(0, 300);

/**
 * Opens (or updates) the staging → main handover pull request on our own fork, never upstream, and never merges it.
 * Every gh call names the repo explicitly (--repo, or the repo in the API path). Never throws.
 * @param {{config: {openPr?: boolean, ghBin: string, targetRepo: string, targetMainBranch: string},
 *   reportPath: string, shiftId: string, gh?: Function, git?: Function, facts?: object}} args
 *   gh(bin, args, {timeoutMs}) -> Promise<{code, stdout, stderr, error?}> (default: runCommand).
 * @returns {Promise<{url: string|null, action: 'created'|'updated'|'skipped', reason?: string}>}
 */
export async function openHandoverPr({ config, reportPath, shiftId, gh = runCommand, git = config.git ?? defaultGit(config), facts }) {
  try {
    if (config.openPr === false) return { ...skipped('turned off (OPEN_PR=0 or --no-pr)'), prs: [] };
    const bin = config.ghBin;
    if (gh === runCommand && !existsSync(bin)) return { ...skipped(`gh not found at ${bin}`), prs: [] };
    const call = (args) => gh(bin, args, { timeoutMs: GH_TIMEOUT_MS });

    const targets = config.targets && config.targets.length
      ? config.targets
      : [{ name: 'default', repo: config.targetRepo, mainBranch: config.targetMainBranch, stagingBranch: config.stagingBranch ?? HANDOVER_HEAD, dir: config.targetDir }];

    let loadedFacts = facts;
    if (!loadedFacts && reportPath && existsSync(join(dirname(reportPath), 'report-facts.json'))) {
      try {
        const parsed = JSON.parse(readFileSync(join(dirname(reportPath), 'report-facts.json'), 'utf8'));
        loadedFacts = parsed.facts;
        if (parsed.teamwork) loadedFacts.teamwork = parsed.teamwork;
        if (parsed.factCheck) loadedFacts.factCheck = parsed.factCheck;
      } catch {}
    }

    const fullReportUrl = `https://github.com/MohanaKrishna090033/graveyard-shift/blob/main/runs/${shiftId}/report.md`;
    const prs = [];
    for (const t of targets) {
      const repo = t.repo;
      const base = t.mainBranch ?? config.targetMainBranch ?? 'master';
      const head = t.stagingBranch ?? config.stagingBranch ?? HANDOVER_HEAD;
      const targetDir = t.dir ?? config.targetDir ?? '.';

      if (!repo) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: 'no target repo configured' });
        continue;
      }

      let ahead = 0;
      try {
        const stdout = await git(['rev-list', '--count', `${base}..${head}`], targetDir);
        ahead = Number(String(stdout).trim());
      } catch (err) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: `could not compare ${head} with ${base} on ${targetDir}: ${err?.message ?? err}` });
        continue;
      }
      if (!Number.isInteger(ahead) || ahead <= 0) {
        prs.push({ target: t.name, url: null, action: 'skipped', reason: 'no commits ahead' });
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

      let bodyContent;
      if (loadedFacts) {
        bodyContent = renderTargetReport(loadedFacts, t.name, {
          stagingBranch: head,
          mainBranch: base,
          targetRepo: repo,
          teamwork: loadedFacts.teamwork,
          factCheck: loadedFacts.factCheck,
        });
      } else {
        let raw = '';
        try { raw = readFileSync(reportPath, 'utf8'); } catch {}
        bodyContent = truncateReportBody(raw, fullReportUrl);
      }

      const safeName = t.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const tempBodyPath = join(tmpdir(), `gs-pr-body-${safeName}-${Date.now()}.md`);
      writeFileSync(tempBodyPath, bodyContent);

      try {
        if (open.length) {
          const { number } = open[0];
          const url = open[0].html_url || open[0].url || null;
          const edit = await call(['api', '--method', 'PATCH', `repos/${repo}/pulls/${number}`, '-F', `body=@${tempBodyPath}`]);
          if (edit.code !== 0) {
            prs.push({ target: t.name, repo, url, action: 'skipped', reason: `could not update pull request #${number}: ${tail(edit)}` });
            continue;
          }
          const commentText = truncateReportBody(`Night ${shiftId} added`, fullReportUrl);
          const comment = await call(['api', '--method', 'POST', `repos/${repo}/issues/${number}/comments`, '-f', `body=${commentText}`]);
          if (comment.code !== 0) {
            prs.push({ target: t.name, repo, url, action: 'updated', reason: `body updated but comment failed: ${tail(comment)}` });
            continue;
          }
          prs.push({ target: t.name, repo, url, action: 'updated' });
          continue;
        }

        const create = await call([
          'pr', 'create', '--repo', repo, '--base', base, '--head', head,
          '--title', `Graveyard Shift: night of ${shiftId.slice(0, 10)}`, '--body-file', tempBodyPath,
        ]);
        if (create.code !== 0) {
          prs.push({ target: t.name, repo, url: null, action: 'skipped', reason: `could not create the pull request on ${repo}: ${tail(create)}` });
          continue;
        }
        const url = String(create.stdout).trim().split('\n').findLast((l) => l.startsWith('http')) ?? null;
        prs.push({ target: t.name, repo, url, action: 'created' });
      } finally {
        try { unlinkSync(tempBodyPath); } catch {}
      }
    }

    const primary = prs.find((r) => r.action === 'created' || r.action === 'updated') ?? prs[0] ?? skipped('no target PRs processed');
    return { url: primary.url ?? null, action: primary.action, reason: primary.reason, prs };
  } catch (err) {
    return { ...skipped(`handover failed: ${err?.message ?? err}`), prs: [] };
  }
}
