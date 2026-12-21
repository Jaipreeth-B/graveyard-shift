# Runs

This folder holds the logs of real overnight runs, written by the shift runner. Logs are never edited by hand.

## Runs

- `2026-12-18T0008-one-fix` (Milestone 1): refused, because the quality gate came back NONE (a new long-lived branch has no new-code baseline in SonarQube Cloud).
- `2026-12-18T0015-one-fix` (Milestone 1): the first proven fix.
- `2026-12-18T0909-shift` (Milestone 2): a three-fix shift. A PLANNED DRILL killed the crew during fix-02's proof; the supervisor restarted it automatically and fix-02 resumed without calling Tirion again. 2 proven, 1 refused (fix-01: mutation score 0.50 below 0.8).
- `2026-12-18T2126-shift`: first safety night, stopped by the operator after 1 hour (drill passed; 8 proven; false refusals from two crew bugs, fixed in the next commit).
- `2026-12-18T2240-shift`: safety night 2, stopped by the operator after 1 hour: false 'still present' refusals because MCP issues carry no hash; fixed in the next commit.
- `2026-12-18T2344-shift`: safety night 3: the fire drill caught a safety hole in the crew's own issue matching (bad fix B3 was proven) and refused the night before touching real code. Fixed in the next commit.
- `2026-12-19T0010-shift`: safety night 4: full drill passed, 52 fixes proven and landed, 16 refused, 3h06 of work until no issues were left on validator.js.
- `refuse-list.json`: the issue refused in that shift (fix-01's weak mutation score), so later shifts skip it.
- `2026-12-19T2338-scout-test`: **INVALID** — operator error: a concurrent Tirion run disrupted the scout test; excluded from evidence. The run directory is absent.
- `2026-12-20T-offline-cpal/`: reconstructed, local-only OpenType CPAL qualification evidence; not an overnight run, historical verdict, gate, or target modification.
