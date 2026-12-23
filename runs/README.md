# Runs

This folder holds the logs of real overnight runs, written by the shift runner. Logs are never edited by hand.

## Runs

- `2026-12-18T0008-one-fix` (Milestone 1): refused, because the quality gate came back NONE (a new long-lived branch has no new-code baseline in SonarQube Cloud).
- `2026-12-18T0015-one-fix` (Milestone 1): the first proven fix.
- `2026-12-18T0909-shift` (Milestone 2): a three-fix shift. A PLANNED DRILL killed the crew during fix-02's proof; the supervisor restarted it automatically and fix-02 resumed without calling Tirion again. 2 proven, 1 refused (fix-01: mutation score 0.50 below 0.8).
- `2026-12-18T1955-shift`: the fire drill could not start (damaged git repo in the proving ground), so the crew touched no real code.
- `2026-12-18T2030-shift`: a three-fix shift after a quick drill; 3 proven.
- `2026-12-18T2100-drill`, `2026-12-19T0009-drill`: fire drills run on their own; both passed.
- `2026-12-18T2126-shift`: first safety night, stopped by the operator after 1 hour (drill passed; 8 proven; false refusals from two crew bugs, fixed in the next commit).
- `2026-12-18T2240-shift`: safety night 2, stopped by the operator after 1 hour: false 'still present' refusals because MCP issues carry no hash; fixed in the next commit.
- `2026-12-18T2344-shift`: safety night 3: the fire drill caught a safety hole in the crew's own issue matching (bad fix B3 was proven) and refused the night before touching real code. Fixed in the next commit.
- `2026-12-19T0010-shift`: safety night 4: full drill passed, 52 fixes proven and landed, 16 refused, 3h06 of work until no issues were left on validator.js.
- `2026-12-19T0713-exceljs-test`, `2026-12-19T0715-exceljs-test`, `2026-12-19T0902-exceljs-int`, `2026-12-19T1330-exceljs-test`, `2026-12-19T1345-exceljs-test`: short trials while exceljs was being added; nothing was proven. The 0715 and 1330 trials were stopped early and have no `done.json`.
- `2026-12-19T1509-opentype-measure`, `2026-12-19T1513-exceljs-measure`, `2026-12-19T1549-mathjs-measure`: short timing runs without a fire drill (0, 0 and 2 proven).
- `2026-12-19T1623-shift`: the first long night, across 5 projects: 175 tried, 69 proven, 104 refused, 2 unfinished; 1 planned kill, 0 unplanned crashes.
- `2026-12-22T0254-shift`: rehearsal with `--adaptive-scout`: 4 proven, 10 refused, 2 crew errors; stopped when the model's usage limit was reached.
- `2026-12-22T0332-shift`: stopped at clock-in before any fix; no `done.json`.
- `2026-12-22T1212-shift`: 45-minute rehearsal: 1 proven, 6 refused, 1 crew error.
- `2026-12-22T2200-shift`: the second long night: 134 tried, 126 proven, 8 refused. Three fixes are listed as unconfirmed; later scans show that `fix-87` and `fix-113` did close their issues, while `fix-109` closed the issue on the neighbouring line and left its own open.
- `refuse-list.json`: every issue refused in any shift, with the reason, so later shifts skip it.
- `forecast.json`: the latest forecast. Each shift that uses one keeps its own copy.
- `crew-memory/`: what the crew remembers about files between shifts.
- `replay-evidence/`: the result of the last `node bin/replay.js` run for each crash point. Running the replay again rewrites these files.
- `2026-12-19T2338-scout-test`: **INVALID** — operator error: a concurrent Tirion run disrupted the scout test; excluded from evidence. The run directory is absent.
- `2026-12-21T-offline-cpal/`: the follow-up CPAL experiment that the dashboards read; also local-only.
- `2026-12-20T-offline-cpal/`: reconstructed, local-only OpenType CPAL qualification evidence; not an overnight run, historical verdict, gate, or target modification.
