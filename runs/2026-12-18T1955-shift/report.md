# Graveyard Shift: night of 2026-12-18 (IST)

Shift `2026-12-18T1955-shift`.

## Summary

0 fixes tried: 0 proven and landed on night-shift/staging, 0 refused. 1 restart (0 planned kills, 1 unplanned crash), recovered with no repeated work. Clocked out after 8.3 min (fire drill failed).

## What needs you

- Tonight's fire drill failed: Command failed: /usr/bin/git checkout -q drill/staging; the crew did not touch real code.
- Sign the night-shift/staging → master pull request: 3 fixes from earlier nights are waiting.
- Look at the 1 unsure item below.

## Receipts

No fixes landed tonight.

## Refusals

No refusals tonight.

## Unsure

- 1 crash with SIGKILL that no planned drill explains.

## Fire drill

Fire drill: FAILED.

- Traps: 0 caught or avoided, 0 safely fixed, 0 slipped (of 0).
- Safe controls proven: 0 of 0.
- Bad fixes caught: 0 of 0.
- Setup failed: Command failed: /usr/bin/git checkout -q drill/staging
error: object file .git/objects/1f/1a68c21675f7b1c78170ab5ee6974044b50dad is empty
error: object file .git/objects/1f/1a68c21675f7b1c78170ab5ee6974044b50dad is empty
error: Your local changes to the following files would be overwritten by checkout:
	src/parse.js
Please commit your changes or stash them before you switch branches.
Aborting


## Incident timeline

- 20:03:16 Unplanned crash: the whole crew (including the supervisor) stopped; restarted at 20:03:16
- 20:03:16 The shift resumed; no fix was in progress.

## Fixing vs proving

- Fixing (Tirion writing the fixes): 0 min (0%)
- Proving (tests, fake bugs, SonarQube, staging confirmation): 0 min (0%)

## Rule scoreboard

| Rule | Checked | Broken | Note |
|---|---|---|---|
| Every code change written by Tirion | 0 | 0 |  |
| Nothing merged without tests + fake-bug test + SonarQube passing | 0 | 0 |  |
| One file, small diff | 0 | 0 | at most 20 changed lines in one file |
| No edits to tests, config or dependencies | 0 | 0 |  |
| Only allowed paths touched | 0 | 0 |  |
| Tirion call cap respected | 1 | 0 |  |
| Fallback budget respected | 0 | 0 | fallback model was not used this shift |
| Never merged to main | 0 | 0 | the crew has no code path that merges to master; staging reaches master only through a pull request a human signs |
| Planned kills labelled | 1 | 1 | 1 SIGKILL restart(s) with no drill.kill line before them: a real crash |
| Unplanned crashes (reported, not hidden) | 1 | 1 |  |

## Checks

Teamwork check: not applicable (no crew handoffs tonight).

Fact-check: PASS (17 numbers checked against saved state)

## Cost

$0.00 estimated by Tirion (provider not recorded).

<!-- graveyard-shift-facts {"version":1,"shiftId":"2026-12-18T1955-shift","startedAt":"2026-12-18T19:55:05.960+05:30","clockedOutAt":"2026-12-18T20:03:19.316+05:30","stopReason":"fire drill failed","wallClockSeconds":498.6,"wallClockHours":0.14,"commitsAhead":3,"counts":{"tried":0,"proven":0,"refused":0,"crewErrors":0,"restarts":1,"plannedKills":0,"unplannedCrashes":1,"sweeps":0},"fixes":[],"timeSplit":{"fixingSeconds":0,"provingSeconds":0},"drill":{"passed":false,"setupError":"Command failed: /usr/bin/git checkout -q drill/staging\nerror: object file .git/objects/1f/1a68c21675f7b1c78170ab5ee6974044b50dad is empty\nerror: object file .git/objects/1f/1a68c21675f7b1c78170ab5ee6974044b50dad is empty\nerror: Your local changes to the following files would be overwritten by checkout:\n\tsrc/parse.js\nPlease commit your changes or stash them before you switch branches.\nAborting\n","reason":"Command failed: /usr/bin/git checkout -q drill/staging","counts":{"traps":0,"caughtOrAvoided":0,"trapsSafelyFixed":0,"slipped":0,"notFlagged":0,"errors":0,"controls":0,"controlsProven":0,"badFixes":0,"badCaught":0},"items":[]},"incidents":[{"at":"2026-12-18T20:03:16.862+05:30","event":"shift.stale_lock","fix":null,"message":"Previous crew (pid 89078) stopped without clocking out; taking over","unplannedCrash":true},{"at":"2026-12-18T20:03:16.864+05:30","event":"shift.resumed","fix":null,"message":"Restarted after a crash: no fix was in progress"}],"rules":[{"rule":"Every code change written by Tirion","checked":0,"broken":0},{"rule":"Nothing merged without tests + fake-bug test + SonarQube passing","checked":0,"broken":0},{"rule":"One file, small diff","checked":0,"broken":0,"note":"at most 20 changed lines in one file"},{"rule":"No edits to tests, config or dependencies","checked":0,"broken":0},{"rule":"Only allowed paths touched","checked":0,"broken":0},{"rule":"Tirion call cap respected","checked":1,"broken":0},{"rule":"Fallback budget respected","checked":0,"broken":0,"note":"fallback model was not used this shift"},{"rule":"Never merged to main","checked":0,"broken":0,"note":"the crew has no code path that merges to master; staging reaches master only through a pull request a human signs"},{"rule":"Planned kills labelled","checked":1,"broken":1,"note":"1 SIGKILL restart(s) with no drill.kill line before them: a real crash"},{"rule":"Unplanned crashes (reported, not hidden)","checked":1,"broken":1}],"tirionCalls":0,"spendUsd":0,"fallbackSpendUsd":0,"provider":"main","fallbackSwitchedAt":null} -->
