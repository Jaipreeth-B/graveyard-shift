import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { openCrewMemory } from '../src/crew/memory.js';
import { scout } from '../src/crew/scout.js';
import { buildTirionPrompt, buildMemoryNotes } from '../src/crew/surgeon.js';
import { seedFromRuns, listMemories } from '../bin/memory.js';
import { collectFacts } from '../src/report/facts.js';
import { renderReport } from '../src/report/render.js';
import { factCheck } from '../src/report/fact-check.js';

test('crew memory: write/recall round trip', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-mem-test-'));
  try {
    const config = loadConfig({ RUNS_DIR: tmp });
    const mem = await openCrewMemory({ config });

    const rec1 = await mem.writeRecord({
      target: 'validator.js',
      file: 'src/lib/isDate.js',
      kind: 'proven',
      content: 'Proven fix on src/lib/isDate.js',
      shiftId: 'shift-1',
      fix: 'fix-01',
      sourceEvent: 'prover_land',
      extraMetadata: { rule: 'javascript:S7773', linesChanged: 2 },
    });
    assert.ok(rec1);
    assert.equal(rec1.content, 'Proven fix on src/lib/isDate.js');

    const rec2 = await mem.writeRecord({
      target: 'validator.js',
      file: 'src/lib/isDate.js',
      kind: 'weak-tests',
      content: 'Mutation testing refused src/lib/isDate.js',
      shiftId: 'shift-1',
      fix: 'fix-02',
      sourceEvent: 'prover_prove',
      extraMetadata: { score: 0.5 },
    });
    assert.ok(rec2);

    const recalled = await mem.recallForFile('src/lib/isDate.js');
    assert.equal(recalled.length, 2);

    const recalledOther = await mem.recallForFile('src/lib/other.js');
    assert.equal(recalledOther.length, 0);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('Scout tie-breaking with memories: proven first, 2+ weak-tests last', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-mem-scout-'));
  try {
    const config = loadConfig({ RUNS_DIR: tmp, TARGET_PROJECT_KEY: 'proj', STAGING_BRANCH: 'stage' });
    const mem = await openCrewMemory({ config });

    // File A has a proven memory
    await mem.writeRecord({
      target: 'validator.js', file: 'src/a.js', kind: 'proven',
      content: 'Proven fix on src/a.js', shiftId: 'shift-1', fix: 'fix-01', sourceEvent: 'prover_land',
    });

    // File C has 2 weak-tests memories
    await mem.writeRecord({
      target: 'validator.js', file: 'src/c.js', kind: 'weak-tests',
      content: 'Weak tests 1 on src/c.js', shiftId: 'shift-1', fix: 'fix-02', sourceEvent: 'prover_prove',
    });
    await mem.writeRecord({
      target: 'validator.js', file: 'src/c.js', kind: 'weak-tests',
      content: 'Weak tests 2 on src/c.js', shiftId: 'shift-2', fix: 'fix-01', sourceEvent: 'prover_prove',
    });

    // File B has no memory

    const mcpIssues = [
      { key: 'ISSUE-C', rule: 'javascript:S7773', component: 'proj:src/c.js', message: 'c', status: 'OPEN', textRange: { startLine: 1 } },
      { key: 'ISSUE-B', rule: 'javascript:S7773', component: 'proj:src/b.js', message: 'b', status: 'OPEN', textRange: { startLine: 1 } },
      { key: 'ISSUE-A', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a', status: 'OPEN', textRange: { startLine: 1 } },
    ];

    const fakeReader = {
      async callTool(name) {
        if (name === 'search_sonar_issues_in_projects') {
          return { content: [{ type: 'text', text: JSON.stringify({ issues: mcpIssues }) }] };
        }
        if (name === 'get_file_coverage_details') {
          return { content: [{ type: 'text', text: JSON.stringify({ summary: { lineCoveragePercent: 100, coverableLines: 10 }, uncoveredLines: [] }) }] };
        }
      },
    };

    const sonarClient = { searchIssues: async () => [] };
    const out = await scout({ config, mcpReader: fakeReader, sonarClient, crewMemory: mem });

    // Candidate order should be ISSUE-A (proven) first, ISSUE-B second, ISSUE-C (2 weak-tests) last
    assert.equal(out.issue.key, 'ISSUE-A');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('revision-scoped memories reprioritize the same revision and invalidate on revision or policy changes', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-mem-revision-'));
  try {
    const config = loadConfig({ RUNS_DIR: tmp, TARGET_PROJECT_KEY: 'proj', STAGING_BRANCH: 'stage' });
    const identity = { ...config, sourceRevision: 'base-revision', policyKey: '{"allowedPaths":["src/"],"allowedRules":["javascript:S7773"]}' };
    const mem = await openCrewMemory({ config: identity });
    const failed = (fix) => ({ runId: fix, sourceRevision: 'base-revision', policyKey: identity.policyKey, steps: {
      scout_pick: { issue: { rule: 'javascript:S7773', file: 'src/a.js', line: 4 }, target: 'validator.js' },
      prover_prove: { proven: false, failedAt: 'mutation', evidence: { mutation: { killed: 1, total: 2, score: 0.5 } } },
      prover_land: { failedAt: 'mutation' },
    } });
    await mem.writeMemoriesFromFixState(failed('fix-01'), { sourceRevision: 'base-revision', policyKey: identity.policyKey });
    await mem.writeMemoriesFromFixState(failed('fix-02'), { sourceRevision: 'base-revision', policyKey: identity.policyKey });
    const records = mem.getAllRecords();
    assert.equal(records.length, 2);
    assert.equal(records[0].metadata.sourceRevision, 'base-revision');
    assert.equal(records[0].metadata.sourceRegion, 'src/a.js:4');

    const issues = [
      { key: 'A', rule: 'javascript:S7773', component: 'proj:src/a.js', message: 'a', status: 'OPEN', textRange: { startLine: 4 } },
      { key: 'B', rule: 'javascript:S7773', component: 'proj:src/b.js', message: 'b', status: 'OPEN', textRange: { startLine: 4 } },
    ];
    const reader = { async callTool(name) {
      if (name === 'search_sonar_issues_in_projects') return { content: [{ text: JSON.stringify({ issues }) }] };
      return { content: [{ text: JSON.stringify({ summary: { lineCoveragePercent: 100, coverableLines: 10 }, uncoveredLines: [] }) }] };
    } };
    const same = await scout({ config: identity, mcpReader: reader, sonarClient: { searchIssues: async () => [] }, crewMemory: mem });
    assert.equal(same.issue.key, 'B');
    const changed = await scout({ config: { ...identity, sourceRevision: 'new-revision' }, mcpReader: reader, sonarClient: { searchIssues: async () => [] }, crewMemory: mem });
    assert.equal(changed.issue.key, 'A');
    const changedPolicy = await scout({ config: { ...identity, allowedPaths: ['src/', 'src/other/'], policyKey: null }, mcpReader: reader, sonarClient: { searchIssues: async () => [] }, crewMemory: mem });
    assert.equal(changedPolicy.issue.key, 'A');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('Surgeon prompt notes (max 5, only for that file)', () => {
  const issue = { rule: 'javascript:S7773', file: 'src/a.js', line: 10, message: 'Fix this' };

  const memories = [
    { metadata: { kind: 'tirion-struggled', reason: 'step_limit' } },
    { metadata: { kind: 'proven', rule: 'javascript:S100', linesChanged: 3 } },
  ];

  const notes = buildMemoryNotes(memories, 'src/a.js');
  assert.equal(notes.length, 2);
  assert.match(notes[0], /Last night Tirion hit step_limit in this file/);
  assert.match(notes[1], /Proven fix on this file for javascript:S100/);

  const prompt = buildTirionPrompt(issue, notes);
  assert.match(prompt, /Notes from past nights:/);
  assert.match(prompt, /- Last night Tirion hit step_limit in this file/);
  assert.match(prompt, /Rules:/);
  assert.match(prompt, /- Change only the file src\/a.js/);

  // Without notes, prompt has no Notes section
  const plainPrompt = buildTirionPrompt(issue);
  assert.equal(plainPrompt.includes('Notes from past nights:'), false);
});

test('seed is idempotent', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-seed-test-'));
  try {
    const runsDir = join(tmp, 'runs');
    const shiftDir = join(runsDir, '2026-12-20T0000-shift');
    const fixDir = join(shiftDir, 'fix-01');
    await mkdir(fixDir, { recursive: true });

    const fakeState = {
      runId: 'fix-01',
      shiftId: '2026-12-20T0000-shift',
      steps: {
        scout_pick: { issue: { rule: 'javascript:S7773', file: 'src/lib/isDate.js', line: 10 }, target: 'validator.js' },
        surgeon_fix: { ok: true, linesChanged: 2, commit: 'abc1234' },
        prover_land: { outcome: 'proven', landed: true },
      },
    };
    await writeFile(join(fixDir, 'state.json'), JSON.stringify(fakeState));

    const config = loadConfig({ RUNS_DIR: runsDir });
    const res1 = await seedFromRuns(config);
    assert.equal(res1.totalNew, 1);

    // Second seed should write 0 new memories
    const res2 = await seedFromRuns(config);
    assert.equal(res2.totalNew, 0);
    assert.equal(res2.totalRecords, 1);

    const listRes = await listMemories(config);
    assert.equal(listRes.counts['proven'], 1);
    assert.equal(listRes.total, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('report line for crew memory', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-report-mem-'));
  try {
    const shiftDir = join(tmp, '2026-12-20T0000-shift');
    const fixDir = join(shiftDir, 'fix-01');
    await mkdir(fixDir, { recursive: true });

    await writeFile(join(shiftDir, 'shift.json'), JSON.stringify({ shiftId: '2026-12-20T0000-shift', fixes: [{ runId: 'fix-01', outcome: 'proven', issueKey: 'k1' }] }));
    await writeFile(join(shiftDir, 'log.jsonl'), [
      JSON.stringify({ event: 'scout.memory', recalled: 3, picks: 2 }),
    ].join('\n'));
    await writeFile(join(fixDir, 'log.jsonl'), JSON.stringify({
      event: 'memory.written', kind: 'proven', file: 'src/lib/isDate.js', target: 'validator.js', message: 'Proven fix on src/lib/isDate.js',
    }));

    const fakeState = {
      runId: 'fix-01',
      shiftId: '2026-12-20T0000-shift',
      steps: {
        scout_pick: { issue: { rule: 'javascript:S7773', file: 'src/lib/isDate.js', line: 10 }, target: 'validator.js' },
        surgeon_fix: { ok: true, linesChanged: 2, commit: 'abc1234' },
        prover_land: { outcome: 'proven', landed: true },
      },
    };
    await writeFile(join(fixDir, 'state.json'), JSON.stringify(fakeState));

    const config = loadConfig({ RUNS_DIR: tmp });
    const mem = await openCrewMemory({ config });
    await mem.writeMemoriesFromFixState(fakeState, { shiftId: '2026-12-20T0000-shift', fixId: 'fix-01' });

    const facts = await collectFacts(shiftDir, { config });
    assert.ok(facts.memory);
    assert.equal(facts.memory.recalled, 3);
    assert.equal(facts.memory.picks, 2);
    assert.equal(facts.memory.written, 1);
    assert.equal(facts.memory.kinds['proven'], 1);

    const md = renderReport(facts);
    assert.match(md, /- Crew memory: recalled 3 memories for 2 picks; wrote 1 new memories \(weak-tests 0, untested-line 0, tirion-struggled 0, proven 1\)/);

    const fc = await factCheck(md, shiftDir, { config });
    assert.equal(fc.passed, true);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
