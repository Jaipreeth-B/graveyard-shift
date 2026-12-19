import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chronicle, buildTemplateStory, createChroniclerTraceEvents, verifyStory } from '../src/crew/chronicler.js';
import { runTeamworkPerFix } from '../src/report/teamwork.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';

const sampleFacts = {
  shiftId: '2026-12-20T0000',
  startedAt: '2026-12-20T00:00:00.000Z',
  counts: {
    tried: 5,
    proven: 3,
    refused: 2,
    crewErrorFixes: 0,
    plannedKills: 1,
    unplannedCrashes: 0,
  },
  wallClockSeconds: 23700, // 395 min or 6h35
  drill: { passed: true, reason: null },
  timeSplit: { fixingSeconds: 100, provingSeconds: 200 },
  rules: [],
  fixes: [],
};

test('buildTemplateStory names fire drill and planned kill separately', () => {
  const story = buildTemplateStory(sampleFacts);
  assert.ok(story.includes('fire drill'));
  assert.ok(story.includes('planned kill'));
  assert.equal(story.includes('fire drill included'), false);
});

test('verifyStory and chronicle strip leading Markdown headings', async () => {
  const storyWithHeading = '# The night in a minute\n\nGood morning! The shift tried 5 fixes: 3 proven and 2 refused. 1 planned kill was executed. Fire drill passed cleanly. Spent 6h35 (395 min).';
  const result = verifyStory(storyWithHeading, sampleFacts);
  assert.equal(result.valid, true);

  const mockRunner = {
    async run() {
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          outcome: { status: 'succeeded' },
          final_text: storyWithHeading,
        }),
      };
    },
  };

  const cronRes = await chronicle({ facts: sampleFacts, config: {}, runner: mockRunner });
  assert.equal(cronRes.rejected, false);
  assert.ok(!cronRes.story.startsWith('#'));
  assert.ok(cronRes.story.startsWith('Good morning!'));
});

test('verifyStory rejects a story with an invented number and falls back to template', async () => {
  const inventedStory = 'Good morning! The shift tried 5 fixes: 4 proven and 1 refused. 1 planned kill was executed.';
  const result = verifyStory(inventedStory, sampleFacts);
  assert.equal(result.valid, false);
  assert.ok(result.offending.includes('4') || result.offending.includes('1'));

  // Test chronicle fallback when story contains invented number
  const mockRunner = {
    async run() {
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          outcome: { status: 'succeeded' },
          final_text: inventedStory,
        }),
      };
    },
  };

  const cronRes = await chronicle({ facts: sampleFacts, config: {}, runner: mockRunner });
  assert.equal(cronRes.rejected, true);
  assert.ok(cronRes.story.includes('3 were proven')); // Uses template story
});

test('createChroniclerTraceEvents adds Chronicler context lease, handoff, and response messages', () => {
  const events = createChroniclerTraceEvents({ story: 'Good morning!', facts: sampleFacts });
  assert.equal(events.length, 3);
  const kinds = events.map((e) => e.kind);
  assert.deepEqual(kinds, ['agent.context_lease.created', 'agent.message.sent', 'agent.message.sent']);

  const lease = events[0].data.contextLease;
  assert.equal(lease.issuer.id, 'prover');
  assert.equal(lease.holder.id, 'chronicler');

  const handoff = events[1].data.message;
  assert.equal(handoff.from.id, 'prover');
  assert.equal(handoff.to.id, 'chronicler');
  assert.equal(handoff.contentSummary, 'night facts ready');

  const response = events[2].data.message;
  assert.equal(response.from.id, 'chronicler');
  assert.equal(response.to.id, 'human');
  assert.ok(response.content.story);
});

test('runTeamworkPerFix aggregates ready vs blocked fixes across fix folders', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'gs-per-fix-'));
  try {
    const shiftDir = join(tmp, 'shift');
    mkdirSync(join(shiftDir, 'fix-01'), { recursive: true });
    mkdirSync(join(shiftDir, 'fix-02'), { recursive: true });

    const now = new Date().toISOString();
    const readyTrace = [
      {
        id: 'e1',
        timestamp: now,
        kind: 'agent.context_lease.created',
        data: {
          contextLease: {
            id: 'l1',
            issuer: { id: 'scout', kind: 'agent' },
            holder: { id: 'surgeon', kind: 'agent' },
            refs: [{ kind: 'file', id: 'a.js' }],
            permissions: ['read'],
            createdAt: now,
          },
        },
      },
      {
        id: 'e2',
        timestamp: now,
        kind: 'agent.task.delegated',
        data: {
          task: {
            id: 't1',
            from: { id: 'scout', kind: 'agent' },
            to: { id: 'surgeon', kind: 'agent' },
            goal: 'fix',
          },
        },
      },
    ];

    const blockedTrace = [
      {
        id: 'e3',
        timestamp: now,
        kind: 'agent.message.sent',
        data: {
          message: {
            id: 'm1',
            from: { id: 'scout', kind: 'agent' },
            to: { id: 'surgeon', kind: 'agent' },
            contentSummary: 'fail',
          },
        },
        outcome: 'failed',
      },
    ];

    writeFileSync(join(shiftDir, 'fix-01', 'trace.json'), JSON.stringify(readyTrace));
    writeFileSync(join(shiftDir, 'fix-02', 'trace.json'), JSON.stringify(blockedTrace));

    const result = await runTeamworkPerFix({ shiftDir });
    assert.equal(result.total, 2);
    assert.equal(result.ready, 1);
    assert.equal(result.blocked, 1);
    assert.equal(result.notChecked, 0);
    assert.deepEqual(result.blockedFixes, ['fix-02']);
    assert.match(result.line, /ready on 1 of 2 fixes; blocked on 1 \(real Tirion failures handled as crew errors: fix-02\)/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
