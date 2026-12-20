/** Exact committed diff metadata shared by Surgeon and Prover. */
export function changedRanges(diff) {
  const ranges = [];
  for (const m of String(diff ?? '').matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    if (count > 0) ranges.push([start, start + count - 1]);
  }
  return ranges;
}

export function changedRangeFromRanges(ranges) {
  if (!ranges?.length) return null;
  return [Math.min(...ranges.map(([start]) => start)), Math.max(...ranges.map(([, end]) => end))];
}

/** Validate the immutable commit diff against the staging baseline. */
export function sameChangedMetadata(expected, actual) {
  return Array.isArray(expected?.changedRanges) &&
    JSON.stringify(expected.changedRanges) === JSON.stringify(actual.changedRanges) &&
    JSON.stringify(expected.changedRange) === JSON.stringify(actual.changedRange) &&
    expected.linesChanged === actual.linesChanged;
}

export async function validateCommitDiff({ git, baseCommit, commit, file, maxChangedLines }) {
  try {
    const parent = String(await git(['rev-parse', `${commit}^`])).trim();
    if (parent !== baseCommit) return { ok: false, reason: `commit parent ${parent} is not captured staging baseline ${baseCommit}` };
    const files = String(await git(['diff', '--name-only', baseCommit, commit])).split('\n').filter(Boolean);
    if (files.length !== 1 || files[0] !== file) {
      return { ok: false, reason: `committed diff must contain only ${file}; found ${files.join(', ') || 'no files'}` };
    }
    const rows = String(await git(['diff', '--numstat', baseCommit, commit, '--', file])).trim().split('\n').filter(Boolean);
    if (rows.length !== 1) return { ok: false, reason: `unexpected committed diff for ${file}` };
    const [added, deleted] = rows[0].split('\t');
    const linesChanged = Number(added) + Number(deleted);
    if (!Number.isInteger(linesChanged) || linesChanged < 1 || linesChanged > maxChangedLines) {
      return { ok: false, reason: `committed diff changed ${added}+/${deleted}- lines; allowed 1..${maxChangedLines}` };
    }
    const diff = await git(['diff', '-U0', baseCommit, commit, '--', file]);
    if (!/^@@ /m.test(String(diff))) return { ok: false, reason: `no committed hunks found for ${file}` };
    const ranges = changedRanges(diff);
    return { ok: true, baseCommit, commit, file, changedRanges: ranges, changedRange: changedRangeFromRanges(ranges), linesChanged };
  } catch (err) {
    return { ok: false, reason: `could not validate committed diff: ${err?.message ?? err}` };
  }
}

/** Validate that a proven verdict still names the exact fix being landed. */
export async function validateProvenFix({ git, fix, verdict, staging, maxChangedLines, isAncestor }) {
  const identity = verdict?.commitIdentity;
  if (!identity || identity.commit !== fix?.commit || identity.baseCommit !== fix?.baseCommit || identity.branch !== fix?.branch) {
    return { ok: false, reason: 'merge — proven verdict commit identity is missing or mismatched' };
  }
  if (!fix?.baseCommit) return { ok: false, reason: 'merge — fix has no captured staging baseline' };
  const checked = await validateCommitDiff({
    git,
    baseCommit: fix.baseCommit,
    commit: fix.commit,
    file: fix.file,
    maxChangedLines,
  });
  if (!checked.ok) return { ok: false, reason: `merge — fix commit is stale or unprovable: ${checked.reason}` };
  try {
    const branchCommit = String(await git(['rev-parse', `refs/heads/${fix.branch}`])).trim();
    if (branchCommit !== fix.commit) return { ok: false, reason: 'merge — fix branch is stale or moved' };
  } catch (err) {
    if (!isAncestor || !(await isAncestor(git, fix.commit, staging))) {
      return { ok: false, reason: `merge — fix branch is stale or unavailable: ${err?.message ?? err}` };
    }
  }
  return { ok: true, ...checked };
}
