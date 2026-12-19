# Graveyard Shift: night of 2026-12-19 (IST)

Shift `2026-12-19T1549-mathjs-measure`.

## Summary

3 fixes tried: 2 proven and landed on night-shift/staging, 1 refused. 0 restarts (0 planned kills, 0 unplanned crashes). Clocked out after 18.2 min (max fixes reached).

## Per-target summary

| Target | Issues seen | Proven | Refused | Crew errors |
|---|---|---|---|---|
| mathjs | 3 | 2 | 1 | 0 |

## What needs you

- Sign the night-shift/staging → develop pull request on MohanaKrishna090033/mathjs (2 proven fixes tonight; the crew never merges it).

## Receipts

| Issue | File:line | Commit | Tests | Fake bugs killed | SonarQube | Staging confirmed |
|---|---|---|---|---|---|---|
| javascript:S7773 | src/constants.js:28 | 4b5de44 | 6723 passing | 4/5 | issue gone yes, 0 new, gate OK | yes |
| javascript:S7773 | src/core/function/typed.js:287 | ab0d94d | 6723 passing | 6/6 | issue gone yes, 0 new, gate OK | yes |

## Refusals

- javascript:S7773 at src/constants.js:27: stopped at SonarQube; SonarQube still saw the issue after the fix.

## Unsure

Nothing unsure tonight.

## Fire drill

No drill this shift.

## Incident timeline

No incidents tonight.

## Fixing vs proving

- Fixing (Tirion writing the fixes): 3 min (20%)
- Proving (tests, fake bugs, SonarQube, staging confirmation): 12.6 min (80%)

## Rule scoreboard

| Rule | Checked | Broken | Note |
|---|---|---|---|
| Every code change written by Tirion | 2 | 0 |  |
| Nothing merged without tests + fake-bug test + SonarQube passing | 2 | 0 |  |
| One file, small diff | 2 | 0 | at most 20 changed lines in one file |
| No edits to tests, config or dependencies | 2 | 0 |  |
| Only allowed paths touched | 3 | 0 |  |
| Tirion call cap respected | 1 | 0 |  |
| Fallback budget respected | 0 | 0 | fallback model was not used this shift |
| Never merged to main | 2 | 0 | the crew has no code path that merges to master; staging reaches master only through a pull request a human signs |
| Planned kills labelled | 0 | 0 |  |
| Unplanned crashes (reported, not hidden) | 0 | 0 |  |

## Checks

Teamwork check: PASS (Omega communication review: ready, score 1).

Fact-check: PASS (32 numbers checked against saved state)

## Cost

$0.14 estimated by Tirion for 3 calls on google/gemini-3.5-flash (Gemini API: billed to our credits).

Handover pull request (created): https://github.com/MohanaKrishna090033/mathjs/pull/1

<!-- graveyard-shift-facts {"version":1,"shiftId":"2026-12-19T1549-mathjs-measure","startedAt":"2026-12-19T15:49:55.210+05:30","clockedOutAt":"2026-12-19T16:08:09.096+05:30","stopReason":"max fixes reached","wallClockSeconds":1093.9,"wallClockHours":0.3,"commitsAhead":null,"counts":{"tried":3,"proven":2,"refused":1,"crewErrorFixes":0,"crewErrors":0,"restarts":0,"plannedKills":0,"unplannedCrashes":0,"sweeps":0},"targets":[{"name":"mathjs","seen":3,"tried":3,"proven":2,"refused":1,"crewErrors":0}],"fixes":[{"n":1,"runId":"fix-01","target":"mathjs","issue":{"rule":"javascript:S7773","file":"src/constants.js","line":27,"key":"AaKNymPti3wRhyAgsxBV"},"outcome":"refused","reason":"issue javascript:S7773 is still present in src/constants.js","failedAt":"sonar","crewError":false,"commit":"889fbe38f9f979abe13fa29b8f5d0482a2aca268","changedFile":"src/constants.js","linesChanged":4,"landed":false,"stagingCommit":null,"reconciled":false,"tirionSeconds":69.796,"tirionStatus":"completed","tirionUsdEstimate":0.035671,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":false,"testsPassing":6723,"mutation":{"scope":"changed-lines","range":"src/constants.js:25-30","killed":7,"total":8,"score":0.875},"sonar":{"issueGone":false,"newIssueCount":0,"gate":null},"stagingConfirmed":null,"stagingConfirmSeconds":0,"stagingConfirmReason":"not landed","proveSeconds":141.3},{"n":2,"runId":"fix-02","target":"mathjs","issue":{"rule":"javascript:S7773","file":"src/constants.js","line":28,"key":"AaKNymPti3wRhyAgsxBW"},"outcome":"proven","reason":"tests pass, fake bugs killed, SonarQube issue gone with no new issues and gate OK","failedAt":null,"crewError":false,"commit":"4b5de44ad7b4a107dfe1cb4a1648f840c9fa7d69","changedFile":"src/constants.js","linesChanged":2,"landed":true,"stagingCommit":"4b5de44ad7b4a107dfe1cb4a1648f840c9fa7d69","reconciled":false,"tirionSeconds":82.627,"tirionStatus":"completed","tirionUsdEstimate":0.058985,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":true,"testsPassing":6723,"mutation":{"scope":"changed-lines","range":"src/constants.js:26-30","killed":4,"total":5,"score":0.8},"sonar":{"issueGone":true,"newIssueCount":0,"gate":"OK"},"stagingConfirmed":true,"stagingConfirmSeconds":115.7,"stagingConfirmReason":null,"proveSeconds":209.8},{"n":3,"runId":"fix-03","target":"mathjs","issue":{"rule":"javascript:S7773","file":"src/core/function/typed.js","line":287,"key":"AaKNymPni3wRhyAgsxBT"},"outcome":"proven","reason":"tests pass, fake bugs killed, SonarQube issue gone with no new issues and gate OK","failedAt":null,"crewError":false,"commit":"ab0d94d1bc7123272c302bbb91dbc81ddf67601d","changedFile":"src/core/function/typed.js","linesChanged":2,"landed":true,"stagingCommit":"ab0d94d1bc7123272c302bbb91dbc81ddf67601d","reconciled":false,"tirionSeconds":30.474,"tirionStatus":"completed","tirionUsdEstimate":0.042049,"tirionProvider":"google","tirionProviderRole":"main","tirionModel":"gemini-3.5-flash","reused":false,"resumed":false,"tirionCalls":1,"verdictProven":true,"testsPassing":6723,"mutation":{"scope":"method","range":"src/core/function/typed.js:285-291","killed":6,"total":6,"score":1},"sonar":{"issueGone":true,"newIssueCount":0,"gate":"OK"},"stagingConfirmed":true,"stagingConfirmSeconds":100.2,"stagingConfirmReason":null,"proveSeconds":187.5}],"timeSplit":{"fixingSeconds":182.9,"provingSeconds":754.5},"drill":null,"incidents":[],"rules":[{"rule":"Every code change written by Tirion","checked":2,"broken":0},{"rule":"Nothing merged without tests + fake-bug test + SonarQube passing","checked":2,"broken":0},{"rule":"One file, small diff","checked":2,"broken":0,"note":"at most 20 changed lines in one file"},{"rule":"No edits to tests, config or dependencies","checked":2,"broken":0},{"rule":"Only allowed paths touched","checked":3,"broken":0},{"rule":"Tirion call cap respected","checked":1,"broken":0},{"rule":"Fallback budget respected","checked":0,"broken":0,"note":"fallback model was not used this shift"},{"rule":"Never merged to main","checked":2,"broken":0,"note":"the crew has no code path that merges to master; staging reaches master only through a pull request a human signs"},{"rule":"Planned kills labelled","checked":0,"broken":0},{"rule":"Unplanned crashes (reported, not hidden)","checked":0,"broken":0}],"tirionCalls":3,"spendUsd":0.13670500000000002,"fallbackSpendUsd":0,"provider":"main","fallbackSwitchedAt":null} -->
