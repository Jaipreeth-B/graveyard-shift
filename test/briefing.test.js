import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateBriefing } from '../bin/briefing.js';

test('V2 briefing renders the verified night facts and links', () => {
  const html = generateBriefing();
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /6h35/);
  assert.match(html, /175/);
  assert.match(html, /69/);
  assert.match(html, /104/);
  assert.match(html, /Five projects|Five projects were in scope/);
  assert.match(html, /validator\.js\/pull\/1/);
  assert.match(html, /opentype\.js\/pull\/1/);
  assert.match(html, /exceljs\/pull\/1/);
  assert.match(html, /mathjs\/pull\/1/);
  assert.match(html, /validator\.js\/commit\/7a1d757a9eabc24d2b1bb8ecbffda5118b5ab6d9/);
  assert.match(html, /graveyard-shift\/blob\/df24645\/runs\/2026-12-19T1623-shift\/fix-40\/log\.jsonl/);
  assert.match(html, /graveyard-shift\/blob\/df24645\/runs\/2026-12-19T1623-shift\/fix-144\/state\.json/);
  assert.match(html, /graveyard-shift\/blob\/df24645\/runs\/2026-12-19T1623-shift\/report\.md/);
  assert.match(html, /graveyard-shift\/blob\/df24645\/runs\/2026-12-19T1623-shift\/fix-82\/state\.json/);
  assert.match(html, /graveyard-shift\/blob\/df24645\/runs\/2026-12-19T1623-shift\/fix-148\/state\.json/);
});

test('V2 briefing keeps fix 144 and the later audit accurate', () => {
  const html = generateBriefing();
  assert.match(html, /1,078/);
  assert.match(html, /9\/10/);
  assert.match(html, /Approve or hold\?/);
  assert.match(html, /<details><summary>Reveal the recorded verdict<\/summary>/);
  assert.doesNotMatch(html, /<details open/);
  assert.doesNotMatch(html, /<input[^>]+radio|disabled/);
  assert.match(html, /3\/4/);
  assert.match(html, /refused before scan/);
  assert.match(html, /XML comment split/);
  assert.match(html, /original <code>42<\/code>, candidate <code>42<\/code>, and injected fault <code>4<\/code>/);
  assert.match(html, /37 unique evidence flags/);
  assert.match(html, /6 moved expressions/);
  assert.match(html, /34 with zero direct mutants/);
  assert.match(html, /3 overlaps/);
  assert.match(html, /49 and 24/);
  assert.match(html, /Historic audit: evidence gap/);
  assert.match(html, /historic audit counts are separate/i);
});

test('V2 briefing escapes dynamic report values before inserting HTML', () => {
  const html = generateBriefing();
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /lang="en"/);
  assert.match(html, /<main>/);
  assert.match(html, /<section/);
});

test('V3 briefing exposes searchable proof cards and grouped refusal actions', () => {
  const html = generateBriefing();
  assert.match(html, /V3 judge dashboard/);
  assert.match(html, /color-scheme:dark/);
  assert.match(html, /id="proof-search"[^>]+oninput=/);
  assert.strictEqual((html.match(/class="proof-card"/g) ?? []).length, 175);
  assert.match(html, /Action:<\/strong>/);
  assert.match(html, /IDs:<\/strong>/);
  assert.match(html, /minutes<\/dt>/);
  assert.match(html, /37 of 69 proven fixes were flagged/);
  assert.match(html, /34 with zero direct mutants/);
  assert.match(html, /six moved expressions/);
  assert.match(html, /three overlaps/);
});
