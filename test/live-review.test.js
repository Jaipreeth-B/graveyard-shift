import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const survivor = {
  file: 'lib/xlsx/xform/sheet/page-margins-xform.js',
  line: 29,
  replacement: 'node.attributes.left && 0.7',
};

async function run(state) {
  const dir = await mkdtemp(join(tmpdir(), 'gs-live-review-'));
  await writeFile(join(dir, 'state.json'), JSON.stringify(state));
  execFileSync('python3', ['tools/live-review.py', '--fix-dir', dir]);
  return { dir, lab: join(dir, 'lab') };
}

function state(overrides = {}) {
  return {
    steps: {
      surgeon_fix: { file: survivor.file, changedRange: [29, 29] },
      prover_prove: {
        proven: false,
        evidence: { mutation: { changedLine: { survived: 1 }, survivors: [survivor] } },
      },
    },
    ...overrides,
  };
}

test('live review generates a deterministic held survivor spec and metadata', async () => {
  const { dir, lab } = await run(state());
  try {
    const spec = await readFile(join(lab, 'spec.cjs'), 'utf8');
    const metadata = JSON.parse(await readFile(join(lab, 'review.json'), 'utf8'));
    assert.match(spec, /protects lib\/xlsx\/xform\/sheet\/page-margins-xform\.js line 29/);
    assert.equal(metadata.reviewOnly, true);
    assert.equal(metadata.status, 'held');
    assert.equal(metadata.replacement, survivor.replacement);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('live review ignores unrelated, proven, and missing survivors', async () => {
  const cases = [
    state({ steps: { surgeon_fix: { file: 'src/other.js', changedRange: [29, 29] }, prover_prove: state().steps.prover_prove } }),
    state({ steps: { ...state().steps, prover_prove: { ...state().steps.prover_prove, proven: true } } }),
    state({ steps: { ...state().steps, prover_prove: { evidence: { mutation: { changedLine: { survived: 1 }, survivors: [] } } } } }),
  ];
  for (const value of cases) {
    const { dir } = await run(value);
    try { await assert.rejects(readFile(join(dir, 'lab', 'spec.cjs'))); }
    finally { await rm(dir, { recursive: true, force: true }); }
  }
});
