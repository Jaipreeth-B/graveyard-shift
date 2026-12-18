# Graveyard Shift: night of 2026-12-18 (IST)

Shift `2026-12-18T0909-shift`.

## Summary

3 fixes tried: 2 proven and landed on night-shift/staging, 1 refused. 1 restart (1 planned kill), recovered with no repeated work. Clocked out after 7 min (max fixes reached).

## What needs you

- Sign the night-shift/staging → master pull request on MohanaKrishna090033/validator.js (2 proven fixes tonight; the crew never merges it).

## Receipts

| Issue | File:line | Commit | Tests | Fake bugs killed | SonarQube | Staging confirmed |
|---|---|---|---|---|---|---|
| javascript:S7773 | src/lib/isDate.js:90 | 5a8516f | 323 passing | 10/10 | issue gone yes, 0 new, gate OK | not checked |
| javascript:S7773 | src/lib/isDivisibleBy.js:6 | 51a47df | 323 passing | 5/5 | issue gone yes, 0 new, gate OK | not checked |

## Refusals

- javascript:S7773 at src/lib/isDate.js:61: stopped at the fake-bug test; the tests missed 2 of 4 fake bugs, so the crew didn't trust them.

## Unsure

Nothing unsure tonight.

## Fire drill

No drill this shift.

## Incident timeline

- 09:12:28 Planned drill: the crew was killed on purpose (SIGKILL) to prove crash recovery.
- 09:12:28 The supervisor stopped the crashed crew's leftover processes.
- 09:12:28 The supervisor restarted the crew after the planned kill.
- 09:12:39 The restarted crew found the old crew's lock and took over.
- 09:12:39 The shift resumed: fix-02 picked up where it stopped; finished steps were not run again.

## Fixing vs proving

- Fixing (Tirion writing the fixes): 2.5 min (46%)
- Proving (tests, fake bugs, SonarQube, staging confirmation): 3 min (54%)

## Rule scoreboard

| Rule | Checked | Broken | Note |
|---|---|---|---|
| Every code change written by Tirion | 2 | 0 |  |
| Nothing merged without tests + fake-bug test + SonarQube passing | 2 | 0 |  |
| One file, small diff | 2 | 0 | at most 20 changed lines in one file |
| No edits to tests, config or dependencies | 2 | 0 |  |
| Never merged to main | 2 | 0 | the crew has no code path that merges to master; staging reaches master only through a pull request a human signs |
| Planned kills labelled | 1 | 0 |  |

## Checks

Teamwork check: PASS (Omega communication review: ready, score 1).

Fact-check: PASS (30 numbers checked against saved state)

## Cost

$0.33 estimated by Tirion (Claude Pro plan: not billed per call).

<!-- graveyard-shift-facts {"version":1,"shiftId":"2026-12-18T0909-shift","startedAt":"2026-12-18T09:09:36.491+05:30","clockedOutAt":"2026-12-18T09:16:35.381+05:30","stopReason":"max fixes reached","wallClockSeconds":418.9,"wallClockHours":0.12,"counts":{"tried":3,"proven":2,"refused":1,"crewErrors":0,"restarts":1,"plannedKills":1,"sweeps":1},"fixes":[{"n":1,"runId":"fix-01","issue":{"rule":"javascript:S7773","file":"src/lib/isDate.js","line":61,"key":"AaKFN1CO_8w_uWy1M4MG"},"outcome":"refused","reason":"mutation score 0.50 below 0.8 (2/4 killed)","failedAt":"mutation","crewError":false,"commit":"aa33b621e5391e84e8774fd26a5316512c9a2b5b","changedFile":"src/lib/isDate.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":50.897,"tirionStatus":"completed","tirionUsdEstimate":0.107645,"reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":323,"mutation":{"scope":null,"range":"src/lib/isDate.js:59-63","killed":2,"total":4,"score":0.5},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":null,"stagingConfirmReason":null,"proveSeconds":13.2},{"n":2,"runId":"fix-02","issue":{"rule":"javascript:S7773","file":"src/lib/isDate.js","line":90,"key":"AaKFN1CO_8w_uWy1M4MF"},"outcome":"proven","reason":"tests pass, fake bugs killed, SonarQube issue gone with no new issues and gate OK","failedAt":null,"crewError":false,"commit":"5a8516f98e9fb8fa519da59bc944cbb47ef5844b","changedFile":"src/lib/isDate.js","linesChanged":2,"landed":true,"stagingCommit":"5a8516f98e9fb8fa519da59bc944cbb47ef5844b","reconciled":false,"tirionSeconds":50.531,"tirionStatus":"completed","tirionUsdEstimate":0.112902,"reused":false,"resumed":true,"tirionCalls":1,"verdictProven":true,"testsPassing":323,"mutation":{"scope":null,"range":"src/lib/isDate.js:88-92","killed":10,"total":10,"score":1},"sonar":{"issueGone":true,"newIssueCount":0,"gate":"OK"},"stagingConfirmed":null,"stagingConfirmSeconds":null,"stagingConfirmReason":null,"proveSeconds":84.9},{"n":3,"runId":"fix-03","issue":{"rule":"javascript:S7773","file":"src/lib/isDivisibleBy.js","line":6,"key":"AaKFN1B7_8w_uWy1M4MB"},"outcome":"proven","reason":"tests pass, fake bugs killed, SonarQube issue gone with no new issues and gate OK","failedAt":null,"crewError":false,"commit":"51a47dfecfe460124cae8755d5bb563c3b701375","changedFile":"src/lib/isDivisibleBy.js","linesChanged":2,"landed":true,"stagingCommit":"51a47dfecfe460124cae8755d5bb563c3b701375","reconciled":false,"tirionSeconds":51.383,"tirionStatus":"completed","tirionUsdEstimate":0.107155,"reused":false,"resumed":false,"tirionCalls":1,"verdictProven":true,"testsPassing":323,"mutation":{"scope":null,"range":"src/lib/isDivisibleBy.js:4-8","killed":5,"total":5,"score":1},"sonar":{"issueGone":true,"newIssueCount":0,"gate":"OK"},"stagingConfirmed":null,"stagingConfirmSeconds":null,"stagingConfirmReason":null,"proveSeconds":84.1}],"timeSplit":{"fixingSeconds":152.8,"provingSeconds":182.2},"drill":null,"incidents":[{"at":"2026-12-18T09:12:28.486+05:30","event":"drill.kill","fix":null,"message":"PLANNED DRILL: killing the crew (pid 35374) with SIGKILL mid-shift to prove crash recovery","pid":35374},{"at":"2026-12-18T09:12:28.500+05:30","event":"supervisor.sweep","fix":null,"message":"Stopped leftover processes from the crashed crew (process group 35374) before restarting"},{"at":"2026-12-18T09:12:28.502+05:30","event":"supervisor.restart","fix":null,"message":"Crew stopped unexpectedly (signal SIGKILL); restarting in 10s, restart 1 of 20","planned":true,"signal":"SIGKILL","code":null},{"at":"2026-12-18T09:12:39.776+05:30","event":"shift.stale_lock","fix":null,"message":"Previous crew (pid 35374) stopped without clocking out; taking over"},{"at":"2026-12-18T09:12:39.777+05:30","event":"shift.resumed","fix":"fix-02","message":"Restarted after a crash: fix-02 had finished surgeon_fix; finished steps will not run again"}],"rules":[{"rule":"Every code change written by Tirion","checked":2,"broken":0},{"rule":"Nothing merged without tests + fake-bug test + SonarQube passing","checked":2,"broken":0},{"rule":"One file, small diff","checked":2,"broken":0,"note":"at most 20 changed lines in one file"},{"rule":"No edits to tests, config or dependencies","checked":2,"broken":0},{"rule":"Never merged to main","checked":2,"broken":0,"note":"the crew has no code path that merges to master; staging reaches master only through a pull request a human signs"},{"rule":"Planned kills labelled","checked":1,"broken":0}]} -->
