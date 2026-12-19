# Graveyard Shift: night of 2026-12-19 (IST)

Shift `2026-12-19T1513-exceljs-measure`.

## Summary

5 fixes tried: 0 proven and landed on night-shift/staging, 5 refused. 0 restarts (0 planned kills, 0 unplanned crashes). Clocked out after 7.5 min (max fixes reached).

## Per-target summary

| Target | Issues seen | Proven | Refused | Crew errors |
|---|---|---|---|---|
| exceljs | 5 | 0 | 5 | 0 |

## What needs you

Nothing tonight.

## Receipts

No fixes landed tonight.

## Refusals

- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:200: stopped at the fake-bug test; the tests missed 57 of 118 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:217: stopped at the fake-bug test; the tests missed 57 of 118 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/workbook-reader.js:238: stopped at the fake-bug test; the tests missed 57 of 118 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:174: stopped at the fake-bug test; the tests missed 61 of 226 fake bugs, so the crew didn't trust them.
- javascript:S7773 at lib/stream/xlsx/worksheet-reader.js:175: stopped at the fake-bug test; the tests missed 61 of 226 fake bugs, so the crew didn't trust them.

## Unsure

Nothing unsure tonight.

## Fire drill

No drill this shift.

## Incident timeline

No incidents tonight.

## Fixing vs proving

- Fixing (Tirion writing the fixes): 4.7 min (75%)
- Proving (tests, fake bugs, SonarQube, staging confirmation): 1.6 min (25%)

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

$0.16 estimated by Tirion for 5 calls on google/gemini-3.5-flash (Gemini API: billed to our credits).

<!-- graveyard-shift-facts {"version":1,"shiftId":"2026-12-19T1513-exceljs-measure","startedAt":"2026-12-19T15:13:40.488+05:30","clockedOutAt":"2026-12-19T15:21:13.115+05:30","stopReason":"max fixes reached","wallClockSeconds":452.6,"wallClockHours":0.13,"commitsAhead":0,"counts":{"tried":5,"proven":0,"refused":5,"crewErrorFixes":0,"crewErrors":0,"restarts":0,"plannedKills":0,"unplannedCrashes":0,"sweeps":0},"targets":[{"name":"exceljs","seen":5,"tried":5,"proven":0,"refused":5,"crewErrors":0}],"fixes":[{"n":1,"runId":"fix-01","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":200,"key":"AaKMvwkfdFLeNZfj5vD3"},"outcome":"refused","reason":"mutation score 0.52 below 0.8 (61/118 killed)","failedAt":"mutation","crewError":false,"commit":"f81553a00d7afe5aa6012f979607b3f40e782fab","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":52.286,"tirionStatus":"completed","tirionUsdEstimate":0.026249,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"method","range":"lib/stream/xlsx/workbook-reader.js:173-283","killed":61,"total":118,"score":0.5169491525423728},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":12.8},{"n":2,"runId":"fix-02","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":217,"key":"AaKMvwkfdFLeNZfj5vD4"},"outcome":"refused","reason":"mutation score 0.52 below 0.8 (61/118 killed)","failedAt":"mutation","crewError":false,"commit":"ad7fa3d9f8f7d09f2f2470a3905d4273b593b7cd","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":48.197,"tirionStatus":"completed","tirionUsdEstimate":0.025683,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"method","range":"lib/stream/xlsx/workbook-reader.js:173-283","killed":61,"total":118,"score":0.5169491525423728},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":12.1},{"n":3,"runId":"fix-03","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/workbook-reader.js","line":238,"key":"AaKMvwkfdFLeNZfj5vD5"},"outcome":"refused","reason":"mutation score 0.52 below 0.8 (61/118 killed)","failedAt":"mutation","crewError":false,"commit":"a3a3f1c9873003134c83bd14e3f534a312228104","changedFile":"lib/stream/xlsx/workbook-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":48.754,"tirionStatus":"completed","tirionUsdEstimate":0.0324,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"method","range":"lib/stream/xlsx/workbook-reader.js:173-283","killed":61,"total":118,"score":0.5169491525423728},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":22.3},{"n":4,"runId":"fix-04","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":174,"key":"AaKMvwk5dFLeNZfj5vD6"},"outcome":"refused","reason":"mutation score 0.73 below 0.8 (165/226 killed)","failedAt":"mutation","crewError":false,"commit":"fd8af58d3e78e3a43c2469613105b516121b3807","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":46.936,"tirionStatus":"completed","tirionUsdEstimate":0.0273,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"method","range":"lib/stream/xlsx/worksheet-reader.js:115-371","killed":165,"total":226,"score":0.7300884955752213},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":23.3},{"n":5,"runId":"fix-05","target":"exceljs","issue":{"rule":"javascript:S7773","file":"lib/stream/xlsx/worksheet-reader.js","line":175,"key":"AaKMvwk5dFLeNZfj5vD7"},"outcome":"refused","reason":"mutation score 0.73 below 0.8 (165/226 killed)","failedAt":"mutation","crewError":false,"commit":"11c53038c73227230cc6a07cf1f6c455997a2dd6","changedFile":"lib/stream/xlsx/worksheet-reader.js","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":84.485,"tirionStatus":"completed","tirionUsdEstimate":0.048083,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":1078,"mutation":{"scope":"method","range":"lib/stream/xlsx/worksheet-reader.js:115-371","killed":165,"total":226,"score":0.7300884955752213},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":23.5}],"timeSplit":{"fixingSeconds":280.7,"provingSeconds":94},"drill":null,"incidents":[],"rules":[{"rule":"Every code change written by Tirion","checked":0,"broken":0},{"rule":"Nothing merged without tests + fake-bug test + SonarQube passing","checked":0,"broken":0},{"rule":"One file, small diff","checked":0,"broken":0,"note":"at most 20 changed lines in one file"},{"rule":"No edits to tests, config or dependencies","checked":0,"broken":0},{"rule":"Only allowed paths touched","checked":5,"broken":5},{"rule":"Tirion call cap respected","checked":1,"broken":0},{"rule":"Fallback budget respected","checked":0,"broken":0,"note":"fallback model was not used this shift"},{"rule":"Never merged to main","checked":0,"broken":0,"note":"the crew has no code path that merges to master; staging reaches master only through a pull request a human signs"},{"rule":"Planned kills labelled","checked":0,"broken":0},{"rule":"Unplanned crashes (reported, not hidden)","checked":0,"broken":0}],"tirionCalls":5,"spendUsd":0.159715,"fallbackSpendUsd":0,"provider":"main","fallbackSwitchedAt":null} -->
