# Graveyard Shift: night of 2026-12-19 (IST)

Shift `2026-12-19T1509-opentype-measure`.

## Summary

5 fixes tried: 0 proven and landed on night-shift/staging, 5 refused. 0 restarts (0 planned kills, 0 unplanned crashes). Clocked out after 4.6 min (max fixes reached).

## Per-target summary

| Target | Issues seen | Proven | Refused | Crew errors |
|---|---|---|---|---|
| opentype.js | 5 | 0 | 5 | 0 |

## What needs you

Nothing tonight.

## Receipts

No fixes landed tonight.

## Refusals

- javascript:S7773 at src/bbox.mjs:30: stopped at the fake-bug test; the tests missed 3 of 8 fake bugs, so the crew didn't trust them.
- javascript:S7773 at src/bbox.mjs:30: stopped at the fake-bug test; the tests missed 3 of 8 fake bugs, so the crew didn't trust them.
- javascript:S7773 at src/bbox.mjs:30: stopped at the fake-bug test; the tests missed 3 of 8 fake bugs, so the crew didn't trust them.
- javascript:S7773 at src/bbox.mjs:30: stopped at the fake-bug test; the tests missed 3 of 8 fake bugs, so the crew didn't trust them.
- javascript:S7773 at src/bbox.mjs:41: stopped at SonarQube; SonarQube still saw the issue after the fix.

## Unsure

Nothing unsure tonight.

## Fire drill

No drill this shift.

## Incident timeline

No incidents tonight.

## Fixing vs proving

- Fixing (Tirion writing the fixes): 2.1 min (63%)
- Proving (tests, fake bugs, SonarQube, staging confirmation): 1.2 min (37%)

## Rule scoreboard

| Rule | Checked | Broken | Note |
|---|---|---|---|
| Every code change written by Tirion | 0 | 0 |  |
| Nothing merged without tests + fake-bug test + SonarQube passing | 0 | 0 |  |
| One file, small diff | 0 | 0 | at most 20 changed lines in one file |
| No edits to tests, config or dependencies | 0 | 0 |  |
| Only allowed paths touched | 5 | 0 |  |
| Tirion call cap respected | 1 | 0 |  |
| Fallback budget respected | 0 | 0 | fallback model was not used this shift |
| Never merged to main | 0 | 0 | the crew has no code path that merges to master; staging reaches master only through a pull request a human signs |
| Planned kills labelled | 0 | 0 |  |
| Unplanned crashes (reported, not hidden) | 0 | 0 |  |

## Checks

Teamwork check: FAIL (Omega communication review: watch, score 0.956).

Fact-check: PASS (17 numbers checked against saved state)

## Cost

$0.14 estimated by Tirion for 5 calls on google/gemini-3.5-flash (Gemini API: billed to our credits).

<!-- graveyard-shift-facts {"version":1,"shiftId":"2026-12-19T1509-opentype-measure","startedAt":"2026-12-19T15:09:03.772+05:30","clockedOutAt":"2026-12-19T15:13:37.409+05:30","stopReason":"max fixes reached","wallClockSeconds":273.6,"wallClockHours":0.08,"commitsAhead":0,"counts":{"tried":5,"proven":0,"refused":5,"crewErrorFixes":0,"crewErrors":0,"restarts":0,"plannedKills":0,"unplannedCrashes":0,"sweeps":0},"targets":[{"name":"opentype.js","seen":5,"tried":5,"proven":0,"refused":5,"crewErrors":0}],"fixes":[{"n":1,"runId":"fix-01","target":"opentype.js","issue":{"rule":"javascript:S7773","file":"src/bbox.mjs","line":30,"key":"AaKNiqEOCHlC6LN3oRn6"},"outcome":"refused","reason":"a fake bug on the changed line itself survived","failedAt":"mutation","crewError":false,"commit":"f37fb302b9366c205248c8b0950e1dfe7f1e993d","changedFile":"src/bbox.mjs","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":25.758,"tirionStatus":"completed","tirionUsdEstimate":0.026892,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":355,"mutation":{"scope":"function","range":"src/bbox.mjs:29-31","killed":5,"total":8,"score":0.625},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":6.9},{"n":2,"runId":"fix-02","target":"opentype.js","issue":{"rule":"javascript:S7773","file":"src/bbox.mjs","line":30,"key":"AaKNiqEOCHlC6LN3oRn7"},"outcome":"refused","reason":"a fake bug on the changed line itself survived","failedAt":"mutation","crewError":false,"commit":"b07d1c948d8fe1a154bdc7047a77d1dd4682bb4e","changedFile":"src/bbox.mjs","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":23.42,"tirionStatus":"completed","tirionUsdEstimate":0.030155,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":355,"mutation":{"scope":"function","range":"src/bbox.mjs:29-31","killed":5,"total":8,"score":0.625},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":6.5},{"n":3,"runId":"fix-03","target":"opentype.js","issue":{"rule":"javascript:S7773","file":"src/bbox.mjs","line":30,"key":"AaKNiqEOCHlC6LN3oRn8"},"outcome":"refused","reason":"a fake bug on the changed line itself survived","failedAt":"mutation","crewError":false,"commit":"08aaf3229dfe8e37769065a83185eb86b5fb37de","changedFile":"src/bbox.mjs","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":21.8,"tirionStatus":"completed","tirionUsdEstimate":0.029872,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":355,"mutation":{"scope":"function","range":"src/bbox.mjs:29-31","killed":5,"total":8,"score":0.625},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":6.6},{"n":4,"runId":"fix-04","target":"opentype.js","issue":{"rule":"javascript:S7773","file":"src/bbox.mjs","line":30,"key":"AaKNiqEOCHlC6LN3oRn9"},"outcome":"refused","reason":"a fake bug on the changed line itself survived","failedAt":"mutation","crewError":false,"commit":"183dd89498d876e4cc96949d05e73f23b559659c","changedFile":"src/bbox.mjs","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":18.059,"tirionStatus":"completed","tirionUsdEstimate":0.020844,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":355,"mutation":{"scope":"function","range":"src/bbox.mjs:29-31","killed":5,"total":8,"score":0.625},"sonar":null,"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":6.6},{"n":5,"runId":"fix-05","target":"opentype.js","issue":{"rule":"javascript:S7773","file":"src/bbox.mjs","line":41,"key":"AaKNiqEOCHlC6LN3oRn-"},"outcome":"refused","reason":"issue javascript:S7773 is still present in src/bbox.mjs","failedAt":"sonar","crewError":false,"commit":"b8dc96feb4b0045e679167dd11358970a86034e5","changedFile":"src/bbox.mjs","linesChanged":2,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":35.417,"tirionStatus":"completed","tirionUsdEstimate":0.032352,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":355,"mutation":{"scope":"function","range":"src/bbox.mjs:39-64","killed":36,"total":39,"score":0.9230769230769231},"sonar":{"issueGone":false,"newIssueCount":0,"gate":null},"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":48}],"timeSplit":{"fixingSeconds":124.5,"provingSeconds":74.6},"drill":null,"incidents":[],"rules":[{"rule":"Every code change written by Tirion","checked":0,"broken":0},{"rule":"Nothing merged without tests + fake-bug test + SonarQube passing","checked":0,"broken":0},{"rule":"One file, small diff","checked":0,"broken":0,"note":"at most 20 changed lines in one file"},{"rule":"No edits to tests, config or dependencies","checked":0,"broken":0},{"rule":"Only allowed paths touched","checked":5,"broken":0},{"rule":"Tirion call cap respected","checked":1,"broken":0},{"rule":"Fallback budget respected","checked":0,"broken":0,"note":"fallback model was not used this shift"},{"rule":"Never merged to main","checked":0,"broken":0,"note":"the crew has no code path that merges to master; staging reaches master only through a pull request a human signs"},{"rule":"Planned kills labelled","checked":0,"broken":0},{"rule":"Unplanned crashes (reported, not hidden)","checked":0,"broken":0}],"tirionCalls":5,"spendUsd":0.140115,"fallbackSpendUsd":0,"provider":"main","fallbackSwitchedAt":null} -->
