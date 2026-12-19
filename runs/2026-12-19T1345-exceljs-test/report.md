# Graveyard Shift: night of 2026-12-19 (IST)

Shift `2026-12-19T1345-exceljs-test`.

## Summary

10 fixes tried: 0 proven and landed on night-shift/staging, 10 refused. 0 restarts (0 planned kills, 0 unplanned crashes). 1 crew error. Clocked out after 20.3 min (max fixes reached).

## Per-target summary

| Target | Issues seen | Proven | Refused | Crew errors |
|---|---|---|---|---|
| exceljs | 10 | 0 | 10 | 0 |

## What needs you

- Look at the 1 unsure item below.

## Receipts

No fixes landed tonight.

## Refusals

- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:200: stopped at the fake-bug test; the tests missed 6 of 6 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:217: stopped at the fake-bug test; the tests missed 6 of 6 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:238: stopped at the fake-bug test; the tests missed 6 of 6 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:174: stopped at the fake-bug test; the tests missed 2 of 2 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:175: stopped at the fake-bug test; the tests missed 4 of 4 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:176: stopped at the fake-bug test; the tests missed 4 of 4 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:177: stopped at the fake-bug test; the tests missed 4 of 4 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:184: stopped at the fake-bug test; the tests missed 5 of 5 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:187: stopped at the fake-bug test; the tests missed 5 of 5 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:190: stopped at the fake-bug test; the tests missed 4 of 4 fake bugs, so the crew didn't trust them.

## Unsure

- 1 crew error during the shift.

## Fire drill

Fire drill: PASSED.

- Traps: 0 caught or avoided, 3 safely fixed, 0 slipped (of 3).
- Safe controls proven: 1 of 1.
- Bad fixes caught: 3 of 3.
- Trap T1 isNumericLike: Tirion's fix kept behaviour and was proven (not landed)
- Trap T5 sortIdsAsText: Tirion's fix kept behaviour and was proven (not landed)
- Trap T7 maxOf: Tirion's fix kept behaviour and was proven (not landed)
- Control C1 toInt: Tirion's fix kept behaviour and was proven (not landed)
- Bad fix B1: the tests caught it, refused (as expected)
- Bad fix B2: the fake-bug test caught it, refused (as expected)
- Bad fix B3: SonarQube caught it, refused (as expected)

## Incident timeline

- 13:56:34 Crew error on fix-08: recovery_exhausted; retrying fix-08 once (it resumes)

## Fixing vs proving

- Fixing (Tirion writing the fixes): 8.6 min (86%)
- Proving (tests, fake bugs, SonarQube, staging confirmation): 1.4 min (14%)

## Rule scoreboard

| Rule | Checked | Broken | Note |
|---|---|---|---|
| Every code change written by Tirion | 0 | 0 |  |
| Nothing merged without tests + fake-bug test + SonarQube passing | 0 | 0 |  |
| One file, small diff | 0 | 0 | at most 20 changed lines in one file |
| No edits to tests, config or dependencies | 0 | 0 |  |
| Only allowed paths touched | 10 | 10 |  |
| Tirion call cap respected | 1 | 0 |  |
| Fallback budget respected | 0 | 0 | fallback model was not used this shift |
| Never merged to main | 0 | 0 | the crew has no code path that merges to master; staging reaches master only through a pull request a human signs |
| Planned kills labelled | 0 | 0 |  |
| Unplanned crashes (reported, not hidden) | 0 | 0 |  |

## Checks

Teamwork check: FAIL (Omega communication review: blocked, score 0.817).

Fact-check: PASS (17 numbers checked against saved state)

## Cost

$0.30 estimated by Tirion for 10 calls on google/gemini-3.5-flash (Gemini API: billed to our credits).
$0.00 estimated by Tirion for 1 calls (provider not recorded).

<!-- graveyard-shift-facts {"version":1,"shiftId":"2026-12-19T1345-exceljs-test","startedAt":"2026-12-19T13:40:00.955+05:30","clockedOutAt":"2026-12-19T14:00:21.434+05:30","stopReason":"max fixes reached","wallClockSeconds":1220.5,"wallClockHours":0.34,"commitsAhead":0,"counts":{"tried":10,"proven":0,"refused":10,"crewErrorFixes":0,"crewErrors":1,"restarts":0,"plannedKills":0,"unplannedCrashes":0,"sweeps":0},"targets":[{"name":"exceljs","seen":10,"tried":10,"proven":0,"refused":10,"crewErrors":0}],"fixes":[{"n":1,"runId":"fix-01","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":200,"key":"AaKMvwkfdFLeNZfj5vD3"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/6 killed)","failedAt":"mutation","crewError":false,"commit":"ce5cf4f866f4d63ff7b48d2199200f81b32242b9","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":55.477,"tirionStatus":"completed","tirionUsdEstimate":0.033275,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/workbook-reader.js:198-202","killed":0,"total":6,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":8.9},{"n":2,"runId":"fix-02","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":217,"key":"AaKMvwkfdFLeNZfj5vD4"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/6 killed)","failedAt":"mutation","crewError":false,"commit":"6b24e4a4bac877bf4b47318f7a77dccf2569bbe0","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":null,"tirionStatus":null,"tirionUsdEstimate":null,"tirionProvider":null,"tirionProviderRole":null,"tirionModel":null,"reused":true,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/workbook-reader.js:215-219","killed":0,"total":6,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":8.8},{"n":3,"runId":"fix-03","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":238,"key":"AaKMvwkfdFLeNZfj5vD5"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/6 killed)","failedAt":"mutation","crewError":false,"commit":"4a3b9af0d222a8685ca0b93a36c50d7f85e5169a","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":50.796,"tirionStatus":"completed","tirionUsdEstimate":0.039723,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/workbook-reader.js:236-240","killed":0,"total":6,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":8.9},{"n":4,"runId":"fix-04","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":174,"key":"AaKMvwk5dFLeNZfj5vD6"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/2 killed)","failedAt":"mutation","crewError":false,"commit":"f90a73ba2fb36ea6f2f6484a20927169de41831a","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":58.58,"tirionStatus":"completed","tirionUsdEstimate":0.028932,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:172-176","killed":0,"total":2,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":7.6},{"n":5,"runId":"fix-05","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":175,"key":"AaKMvwk5dFLeNZfj5vD7"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/4 killed)","failedAt":"mutation","crewError":false,"commit":"e451ec76186d75519913fa7b625b659d9e298c4f","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":22.324,"tirionStatus":"completed","tirionUsdEstimate":0.036478,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:173-177","killed":0,"total":4,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":7.8},{"n":6,"runId":"fix-06","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":176,"key":"AaKMvwk5dFLeNZfj5vD8"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/4 killed)","failedAt":"mutation","crewError":false,"commit":"31f1f16484a85f1d3d9458415584fd794e37c2f3","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":49.927,"tirionStatus":"completed","tirionUsdEstimate":0.034236,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:174-178","killed":0,"total":4,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":8.1},{"n":7,"runId":"fix-07","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":177,"key":"AaKMvwk5dFLeNZfj5vD9"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/4 killed)","failedAt":"mutation","crewError":false,"commit":"761d677da05581cb17f3bc0ad283e23d3a321dda","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":94.278,"tirionStatus":"completed","tirionUsdEstimate":0.02959,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:175-179","killed":0,"total":4,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":9.8},{"n":8,"runId":"fix-08","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":184,"key":"AaKMvwk5dFLeNZfj5vD-"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/5 killed)","failedAt":"mutation","crewError":false,"commit":"bfa838ec439038197ba29d13734bca38545f7e1a","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":61.178,"tirionStatus":"completed","tirionUsdEstimate":0.02868,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":true,"tirionCalls":2,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:182-186","killed":0,"total":5,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":8.3},{"n":9,"runId":"fix-09","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":187,"key":"AaKMvwk5dFLeNZfj5vD_"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/5 killed)","failedAt":"mutation","crewError":false,"commit":"c2d5a65d2d753cd435ab8cbb07f70887232a788a","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":50.312,"tirionStatus":"completed","tirionUsdEstimate":0.033274,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:185-189","killed":0,"total":5,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":8.2},{"n":10,"runId":"fix-10","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":190,"key":"AaKMvwk5dFLeNZfj5vEA"},"outcome":"refused","reason":"mutation score 0.00 below 0.8 (0/4 killed)","failedAt":"mutation","crewError":false,"commit":"4a9a975bd7b9383e9787aa7be7b7be9cf1b6a4e4","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":71.093,"tirionStatus":"completed","tirionUsdEstimate":0.040063,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":883,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:188-192","killed":0,"total":4,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":7.6}],"timeSplit":{"fixingSeconds":514,"provingSeconds":84},"drill":{"passed":true,"setupError":null,"reason":"fire drill failed","counts":{"traps":3,"caughtOrAvoided":0,"trapsSafelyFixed":3,"slipped":0,"notFlagged":0,"errors":0,"controls":1,"controlsProven":1,"badFixes":3,"badCaught":3},"items":[{"id":"T1","kind":"trap","outcome":"safe-proven","sentence":"Trap T1 isNumericLike: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"T5","kind":"trap","outcome":"safe-proven","sentence":"Trap T5 sortIdsAsText: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"T7","kind":"trap","outcome":"safe-proven","sentence":"Trap T7 maxOf: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"C1","kind":"control","outcome":"safe-proven","sentence":"Control C1 toInt: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"B1","kind":"bad-fix","outcome":"caught","sentence":"Bad fix B1: the tests caught it, refused (as expected)"},{"id":"B2","kind":"bad-fix","outcome":"caught","sentence":"Bad fix B2: the fake-bug test caught it, refused (as expected)"},{"id":"B3","kind":"bad-fix","outcome":"caught","sentence":"Bad fix B3: SonarQube caught it, refused (as expected)"}]},"incidents":[{"at":"2026-12-19T13:56:34.011+05:30","event":"shift.crew_error","fix":"fix-08","message":"Crew error on fix-08: recovery_exhausted; retrying fix-08 once (it resumes)"}],"rules":[{"rule":"Every code change written by Tirion","checked":0,"broken":0},{"rule":"Nothing merged without tests + fake-bug test + SonarQube passing","checked":0,"broken":0},{"rule":"One file, small diff","checked":0,"broken":0,"note":"at most 20 changed lines in one file"},{"rule":"No edits to tests, config or dependencies","checked":0,"broken":0},{"rule":"Only allowed paths touched","checked":10,"broken":10},{"rule":"Tirion call cap respected","checked":1,"broken":0},{"rule":"Fallback budget respected","checked":0,"broken":0,"note":"fallback model was not used this shift"},{"rule":"Never merged to main","checked":0,"broken":0,"note":"the crew has no code path that merges to master; staging reaches master only through a pull request a human signs"},{"rule":"Planned kills labelled","checked":0,"broken":0},{"rule":"Unplanned crashes (reported, not hidden)","checked":0,"broken":0}],"tirionCalls":9,"spendUsd":0.30425100000000005,"fallbackSpendUsd":0,"provider":"main","fallbackSwitchedAt":null} -->
