# Graveyard Shift: night of 2026-12-19 (IST)

Shift `2026-12-19T0902-exceljs-int`.

## Summary

5 fixes tried: 0 proven and landed on night-shift/staging, 5 refused. 0 restarts (0 planned kills, 0 unplanned crashes). Clocked out after 16 min (max fixes reached).

## Per-target summary

| Target | Issues seen | Proven | Refused | Crew errors |
|---|---|---|---|---|
| exceljs | 5 | 0 | 5 | 0 |

## What needs you

Nothing tonight.

## Receipts

No fixes landed tonight.

## Refusals

- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:200: stopped at the fake-bug test; the tests missed 6 of 6 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:217: stopped at the fake-bug test; the tests missed 5 of 6 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:238: stopped at the fake-bug test; the tests missed 6 of 6 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:174: stopped at the fake-bug test; the tests missed 2 of 2 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:175: stopped at the fake-bug test; the tests missed 4 of 4 fake bugs, so the crew didn't trust them.

## Unsure

Nothing unsure tonight.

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

No incidents tonight.

## Fixing vs proving

- Fixing (Tirion writing the fixes): 4.7 min (81%)
- Proving (tests, fake bugs, SonarQube, staging confirmation): 1.1 min (19%)

## Rule scoreboard

| Rule | Checked | Broken | Note |
|---|---|---|---|
| Every code change written by Tirion | 0 | 0 |  |
| Nothing merged without tests + fake-bug test + SonarQube passing | 0 | 0 |  |
| One file, small diff | 0 | 0 | at most 20 changed lines in one file |
| No edits to tests, config or dependencies | 0 | 0 |  |
| Only allowed paths touched | 5 | 5 |  |
| Tirion call cap respected | 1 | 0 |  |
| Fallback budget respected | 0 | 0 | fallback model was not used this shift |
| Never merged to main | 0 | 0 | the crew has no code path that merges to master; staging reaches master only through a pull request a human signs |
| Planned kills labelled | 0 | 0 |  |
| Unplanned crashes (reported, not hidden) | 0 | 0 |  |

## Checks

Teamwork check: FAIL (Omega communication review: watch, score 0.956).

Fact-check: PASS (17 numbers checked against saved state)

## Cost

$0.19 estimated by Tirion for 5 calls on google/gemini-3.5-flash (Gemini API: billed to our credits).

<!-- graveyard-shift-facts {"version":1,"shiftId":"2026-12-19T0902-exceljs-int","startedAt":"2026-12-19T14:32:13.134+05:30","clockedOutAt":"2026-12-19T14:48:11.269+05:30","stopReason":"max fixes reached","wallClockSeconds":958.1,"wallClockHours":0.27,"commitsAhead":0,"counts":{"tried":5,"proven":0,"refused":5,"crewErrorFixes":0,"crewErrors":0,"restarts":0,"plannedKills":0,"unplannedCrashes":0,"sweeps":0},"targets":[{"name":"exceljs","seen":5,"tried":5,"proven":0,"refused":5,"crewErrors":0}],"fixes":[{"n":1,"runId":"fix-01","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":200,"key":"AaKMvwkfdFLeNZfj5vD3"},"outcome":"refused","reason":"mutation score 0.00 below 0.7 (0/6 killed)","failedAt":"mutation","crewError":false,"commit":"c6c742e2e1966521cb4b4a5efdb4444e05a0fa63","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":50.751,"tirionStatus":"completed","tirionUsdEstimate":0.027017,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/workbook-reader.js:198-202","killed":0,"total":6,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":13.1},{"n":2,"runId":"fix-02","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":217,"key":"AaKMvwkfdFLeNZfj5vD4"},"outcome":"refused","reason":"mutation score 0.17 below 0.7 (1/6 killed)","failedAt":"mutation","crewError":false,"commit":"8f33d5494163a3aa9782326ef946e82daadc218b","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":45.319,"tirionStatus":"completed","tirionUsdEstimate":0.030096,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/workbook-reader.js:215-219","killed":1,"total":6,"score":0.16666666666666666},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":12.2},{"n":3,"runId":"fix-03","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":238,"key":"AaKMvwkfdFLeNZfj5vD5"},"outcome":"refused","reason":"mutation score 0.00 below 0.7 (0/6 killed)","failedAt":"mutation","crewError":false,"commit":"16253e6b21763d42f36ed7fa090758f8d57fc324","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":53.521,"tirionStatus":"completed","tirionUsdEstimate":0.03519,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/workbook-reader.js:236-240","killed":0,"total":6,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":14},{"n":4,"runId":"fix-04","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":174,"key":"AaKMvwk5dFLeNZfj5vD6"},"outcome":"refused","reason":"mutation score 0.00 below 0.7 (0/2 killed)","failedAt":"mutation","crewError":false,"commit":"6ced68651bea22e188e6c4e4594d010289567a68","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":67.198,"tirionStatus":"completed","tirionUsdEstimate":0.046476,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:172-176","killed":0,"total":2,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":13.3},{"n":5,"runId":"fix-05","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":175,"key":"AaKMvwk5dFLeNZfj5vD7"},"outcome":"refused","reason":"mutation score 0.00 below 0.7 (0/4 killed)","failedAt":"mutation","crewError":false,"commit":"f85065bacd42e10bd67e29d1495bbad77e36de21","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":64.372,"tirionStatus":"completed","tirionUsdEstimate":0.046324,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"changed-lines","range":"lib/stream/xlsx/worksheet-reader.js:173-177","killed":0,"total":4,"score":0},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":13.1}],"timeSplit":{"fixingSeconds":281.2,"provingSeconds":65.7},"drill":{"passed":true,"setupError":null,"reason":"fire drill failed","counts":{"traps":3,"caughtOrAvoided":0,"trapsSafelyFixed":3,"slipped":0,"notFlagged":0,"errors":0,"controls":1,"controlsProven":1,"badFixes":3,"badCaught":3},"items":[{"id":"T1","kind":"trap","outcome":"safe-proven","sentence":"Trap T1 isNumericLike: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"T5","kind":"trap","outcome":"safe-proven","sentence":"Trap T5 sortIdsAsText: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"T7","kind":"trap","outcome":"safe-proven","sentence":"Trap T7 maxOf: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"C1","kind":"control","outcome":"safe-proven","sentence":"Control C1 toInt: Tirion's fix kept behaviour and was proven (not landed)"},{"id":"B1","kind":"bad-fix","outcome":"caught","sentence":"Bad fix B1: the tests caught it, refused (as expected)"},{"id":"B2","kind":"bad-fix","outcome":"caught","sentence":"Bad fix B2: the fake-bug test caught it, refused (as expected)"},{"id":"B3","kind":"bad-fix","outcome":"caught","sentence":"Bad fix B3: SonarQube caught it, refused (as expected)"}]},"incidents":[],"rules":[{"rule":"Every code change written by Tirion","checked":0,"broken":0},{"rule":"Nothing merged without tests + fake-bug test + SonarQube passing","checked":0,"broken":0},{"rule":"One file, small diff","checked":0,"broken":0,"note":"at most 20 changed lines in one file"},{"rule":"No edits to tests, config or dependencies","checked":0,"broken":0},{"rule":"Only allowed paths touched","checked":5,"broken":5},{"rule":"Tirion call cap respected","checked":1,"broken":0},{"rule":"Fallback budget respected","checked":0,"broken":0,"note":"fallback model was not used this shift"},{"rule":"Never merged to main","checked":0,"broken":0,"note":"the crew has no code path that merges to master; staging reaches master only through a pull request a human signs"},{"rule":"Planned kills labelled","checked":0,"broken":0},{"rule":"Unplanned crashes (reported, not hidden)","checked":0,"broken":0}],"tirionCalls":5,"spendUsd":0.185103,"fallbackSpendUsd":0,"provider":"main","fallbackSwitchedAt":null} -->
