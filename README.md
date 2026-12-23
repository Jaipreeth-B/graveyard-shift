# Graveyard Shift

> Fix fast. Prove slow.

Graveyard Shift is an overnight crew of AI agents built on Omega, Future AGI's agent framework (npm packages `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory`).

Each night it clears SonarQube issues on a public fork of a JavaScript library, and it only merges a fix it can prove:

- Tirion (Sonar's coding agent) writes every code change.
- Mutation testing (Stryker) checks that the tests would catch a mistake.
- The SonarQube quality gate must pass before anything reaches the staging branch.

A human approves staging into main. The crew never merges to main, and it never opens PRs upstream.

Built for the Night Shift hackathon (Sonar + Future AGI).

## Dashboard

**[Morning Gathering](docs/morning.html)** · Download the HTML and open it offline to explore the December 22 and December 19 shifts. Watch the recap, see why each fix passed or not in Galaxy of Projects, and save your own list. [Refresh with local data](dashboard/morning/README.md).

Build with `node dashboard/build.cjs`; view the [village dashboard](docs/village.html).

## Try it in one command (no tokens)

```bash
node bin/replay.js
```

From a fresh clone: `npm ci && node bin/replay.js`

Replays recorded SonarQube results, runs real tests + Stryker on the fire-drill proving ground with a recorded fix (no Tirion), plants a planned SIGKILL mid-proof, restarts and re-runs only the proof, then prints the verdict. Needs Node 22+ and npm registry access to install the proving-ground test tools (mocha, Stryker); no SonarQube, GitHub, Future AGI or Gemini credentials and no calls to them. Takes about 9 seconds.

## The crew

```
SonarQube Cloud ──▶ Scout ──▶ Surgeon ──▶ Prover ──▶ night-shift/staging
 (issues)          (reads     (Tirion     (tests →        (fast-forward merge,
                   via MCP)   writes)     Stryker ≥80%    then rescan staging)
                                           → SonarQube gate)
```

- **Scout** reads open SonarQube issues through Sonar's MCP server (read-only tools), skipping anything on the refuse-list.
- **Surgeon** hands each fix to **Tirion** running headless as an Omega worker. Tirion may only touch `src/`.
- **Prover** runs, in order: the target's tests → the fake-bug test (Stryker mutation testing on the whole changed function, at least 80% killed) → **SonarQube** (the issue is gone, no new issues, quality gate OK). It stops at the first failure and the fix is refused.
- A proven fix is fast-forward merged into `night-shift/staging`, and SonarQube rescans staging to confirm the issue closed.
- Every outcome is written back to the issue as a **receipt** (comment + tag `graveyard-shift-fixed` or `graveyard-shift-refused`).
- At clock-out the **morning report** is re-derived from saved state, fact-checked by a separate pass, and becomes the body of a handover PR `night-shift/staging → master` on our fork.

**Adaptive Scout is observational only:** after Scout picks an issue, it may record a `would-defer` signal from three earlier mutation refusals in the same target/file and method range. It does not alter ordering or eligibility, and its use of saved runs is a historical simulation only; it never touches `runs/` or external systems.

Crash safety: Omega checkpoints every step plus a durable tool journal. A supervisor restarts the crew after a kill, and finished work is never repeated — Tirion is never called twice for a fix it already committed.

## Targets

| Target | Repo | Main Branch | Stryker Runner | Max Mutate Lines | Time per Fix |
|---|---|---|---|---|---|
| `validator.js` | `MohanaKrishna090033/validator.js` | `master` | Mocha plugin | 200 | ~10–30 s |
| `opentype.js` | `MohanaKrishna090033/opentype.js` | `master` | Mocha plugin | 200 | ~10–30 s |
| `exceljs` | `MohanaKrishna090033/exceljs` | `master` | Mocha plugin | 300 | ~15–45 s |
| `dayjs` | `MohanaKrishna090033/dayjs` | `master` | Jest runner | 200 | ~15–45 s |
| `mathjs` | `MohanaKrishna090033/mathjs` | `develop` | Command runner | 120 | ~3–6 min (covered by 15 min `commandTimeoutMs`) |

## Status (Dec 19, 2026)

Safety night `2026-12-19T0010-shift` on our `validator.js` fork (00:10–03:16 IST) — real numbers from `runs/2026-12-19T0010-shift/`:

- **71 fixes tried: 52 proven and landed on `night-shift/staging`, 16 refused, 3 left unfinished by 6 crew errors.**
- Clock-in fire drill passed: 8 of 8 traps handled safely (7 safely fixed, 1 safely refused), 2 of 2 safe controls proven, 3 of 3 deliberately bad fixes refused.
- SonarQube `javascript:S7773` open on staging: **102 → 36**.
- 0 restarts (0 planned kills, 0 unplanned crashes). Clocked out after 185.8 minutes with "no issues left".
- Earlier runs (nights 1–3, Dec 18) are kept as they happened, including the night **the fire drill caught a safety hole in the crew's own checking code** (a deliberately bad fix passed) and refused to touch real code.

What is honest about that night, and what is next:

- Only **3h06** elapsed: `validator.js` ran out of allowed issues. `dayjs` is being wired in as a second target so the Dec 21 main night has at least 6.5 hours of genuine work.
- All 52 fixes were one rule (`S7773`). Spreading Scout across more rules is on the list.
- Staging confirmation was recorded for only **4 of 51** fixes tonight (47 show `stagingConfirmed: false`), so most receipts say "not recorded". Whether that is SonarQube scan lag or a real failure is being checked; the report will keep stating it honestly either way.
- 16 refusals — a third of them for "tests missed N of M fake bugs" (weak tests elsewhere in the function, not a behaviour-changing fix). Classifying refusals is on the list.

## V2 judge morning handover

Generate the standalone, accessible Dec 19 briefing locally. It reads the preserved report facts and fix-144 state only; it starts no server and needs no credentials:

```sh
node bin/briefing.js > morning.html
```

## Running a shift

```sh
npm run night-shift -- --hours 6.5            # supervisor: runs bin/shift.js and restarts it after a crash
npm run night-shift -- --shift-id 2026-12-18T2300-shift --max-fixes 5 --no-staging-scan
```

The supervisor always passes an explicit `--shift-id`, so a restart continues the same shift: an unfinished fix resumes from its last finished step and the deadline never moves. Stop it with Ctrl-C (it does not restart then). Options: `--hours`, `--max-fixes`, `--retry-refused` (try issues refused in earlier shifts again), `--no-staging-scan` (skip the clock-in scan of staging), `--drill full|quick|off` (control the clock-in fire drill). `npm run shift` runs one crew without the supervisor.

## Running the real night

To survive host-level WSL VM restarts that kill both the crew and supervisor inside Linux, run the PowerShell keep-alive script from Windows.

Real nights use `config/targets.json` by default (unless `TARGETS_JSON` is set) and run through 5 target repositories in order:
1. `validator.js`: ~102 issues (`S7773`), Mocha plugin fake-bug runner
2. `opentype.js`: ~62 issues (`S7773`), Mocha plugin fake-bug runner
3. `exceljs`: ~99 issues (`S7773`), Mocha plugin fake-bug runner
4. `dayjs`: ~62 issues (`S7773`), Jest runner fake-bug runner
5. `mathjs`: ~74 issues (`S7773`), Command runner fake-bug runner

When one target has no issues left, the shift automatically moves to the next target.

### Operator Checklist (Windows & WSL)

1. **Host Setup (Windows)**:
   - Charger plugged in.
   - Laptop lid open.
   - Sleep set to "Never" on AC power.
2. **Night Settings (Ubuntu)**:
   - Copy `config/night.env.example` to `~/.config/night-shift/night.env` in Ubuntu:
     ```sh
     mkdir -p ~/.config/night-shift && cp config/night.env.example ~/.config/night-shift/night.env
     ```
   - (Note: Never put secrets, API keys, or tokens in `night.env`).
3. **Start Keep-Alive (PowerShell)**:
   - Start PowerShell on Windows and run:
     ```powershell
     powershell -ExecutionPolicy Bypass -File "\\wsl.localhost\Ubuntu\home\krish\graveyard-shift\scripts\keep-night-alive.ps1" -ShiftId <YYYY-MM-DDTHHMM>-shift -Hours 6.5 -Drill full
     ```
   - `keep-night-alive.ps1` runs `scripts/night-shift-once.sh` inside WSL every 60 seconds.
   - Stopping the crew stays stopped; run `night-shift-once.sh --shift-id <id> --resume` to resume it.
   - From Windows, resume with `keep-night-alive.ps1 -ShiftId <id> -Resume`.
   - A WSL restart still recovers automatically because shutdowns do not leave a stopped marker.
4. **How to Watch (Ubuntu)**:
   - Monitor the console output in Ubuntu:
     ```sh
     tail -f runs/<shift>/console.log
     ```
5. **How to Stop**:
   - Press `Ctrl-C` in the PowerShell window.
   - Then kill the supervisor PID in `runs/<shift>/supervisor.pid` with `SIGTERM` in Ubuntu:
     ```sh
     kill $(cat runs/<shift>/supervisor.pid)
     ```
6. **Outputs**:
   - The morning report appears in `runs/<shift>/report.md`.
   - The handover PR appears on GitHub target repo (`MohanaKrishna090033/validator.js`).

   Before a shift, run `node bin/forecast.js` in the daytime. It plants fake bugs in today's code and sees whether each project's own tests catch them. The Scout works on provable issues first, weak ones last, and leaves impossible ones alone. The forecast never replaces the proof; the morning report shows forecast against result.

Hard caps protect the night:
- **Allowed paths**: `src/` only (never `test/`, config, lockfiles, manifests or `.github/`).
- **Tirion call cap**: 230 calls per shift.
- **Command time cap**: 15 minutes per test/mutation/scanner command (covers mathjs Stryker command runner runs up to ~3–6 min).
- **Model fallback**: Gemini fallback (`gemini-3.5-flash`, $10 budget) when the Claude plan runs out.
- **Clock-in fire drill**: runs before touching real code; a failed drill refuses the night.

Kill drill (a planned, labelled crash to prove recovery), in a second terminal:

```sh
npm run kill-drill -- --shift-id 2026-12-18T2300-shift --after-event surgeon.fixed --nth 1 --delay-seconds 5
```

It writes a `drill.kill` line into the shift log, then SIGKILLs the crew (never the supervisor), which restarts it.

Where things go (`runs/`):

- `runs/<shiftId>/log.jsonl`: shift, supervisor and drill events (India time); `shift.json`: the ledger and fixed deadline; `done.json`: counts once the shift clocks out; `lock`, `worker.pid`, `supervisor.pid`.
- `runs/<shiftId>/fix-01/`, `fix-02/`, ...: one normal run folder per fix (log.jsonl, state.json, checkpoint, journal, trace).
- `runs/refuse-list.json`: issues refused in any shift, with the reason; later shifts skip them.
- See `runs/README.md` for the full map of the evidence.

## The fire drill

Before a shift the crew practises on a tiny proving-ground library (`drill/proving-ground/`, CommonJS, mocha) full of traps: real SonarQube issues whose obvious fix changes behaviour (`!isNaN` -> `Number.isNaN`, `isFinite` -> `Number.isFinite`, a numeric compare added to a deliberate text sort, an initial value added to `reduce`), plus 2 safe controls (`parseInt`/`parseFloat` -> `Number.*`, which really are identical).

```sh
npm run drill                                   # every trap, control and bad fix
npm run drill -- --only T1,T5,C1,B1,B2,B3       # a quick drill
```

The drill copies the template into `DRILL_DIR` (default `~/ns-work/proving-ground`; the operator installs its `node_modules`, the drill never runs npm), commits it on `drill/staging`, scans it into the SonarQube project `DRILL_PROJECT_KEY` (default `mohanakrishna090033_proving-ground`), then sends each flagged trap and control through Surgeon (a real Tirion call) and the Prover. Hidden checks in `drill/judge/` (Tirion never sees them) decide whether each fix kept behaviour. It also feeds 3 deliberately bad fixes (`drill/bad-fixes/`) straight to the Prover: one the tests catch, one only the whole-function fake-bug test catches, and one that leaves the SonarQube issue in place. Nothing is ever landed, and every fix branch is deleted afterwards.

The drill passes only if no behaviour-changing fix is proven and all bad fixes are refused. Results go to `runs/<YYYY-MM-DDTHHMM>-drill/drill.json` and `log.jsonl` (`drill.started`, one `drill.item` per item, `drill.passed` / `drill.failed`). `drill/` is excluded from this repo's own SonarQube analysis.

## Judge replay (pull-the-plug on the proving ground, no tokens)

Shipped as the one command above (`node bin/replay.js`), replaying recorded SonarQube results on the proving ground with no tokens. Recorded scans are labeled and never contact SonarQube.

For the V2 recovery drill, use `node bin/replay.js --after-push`. It creates only a temporary local bare Git remote and a persistent fake Sonar receipt, kills the worker immediately after its first successful push, and lets the supervisor recover from the existing checkpoint/reconciliation path. The audit must show one landed SHA, one receipt, one Surgeon execution and one push. The default replay remains the mid-proof kill; `--keep` retains only that run's temporary evidence for inspection.

The V2 submission was verified locally with `node bin/replay.js --after-push` and the standalone briefing command above. The test-writer qualification is deliberately a toy, test-only workflow: it uses a temporary `clampScore` fixture, checks a proposed test twice, checks a separate behavior-preserving implementation, requires an injected fault to fail with an `AssertionError` showing expected and actual values, and lets an independent hidden test reject a bad candidate. It never edits `src/`, touches `runs/`, or calls a hosted service. A hosted dashboard is optional and remains a waitlist item; the local replay, briefing, and receipts are the submission evidence.

## Tests and CI

```sh
npm test              # node --test
npm run test:coverage
```

This repo's own SonarQube project (`MohanaKrishna090033_graveyard-shift`) runs in CI with the quality gate on `main`.

## Links

- Crew repo (public, MIT): https://github.com/MohanaKrishna090033/graveyard-shift
- Target fork: https://github.com/MohanaKrishna090033/validator.js
- Handover PR (staging → master, waiting for a human): https://github.com/MohanaKrishna090033/validator.js/pull/1
- SonarQube Cloud projects (org `mohanakrishna090033`): `MohanaKrishna090033_graveyard-shift`, `mohanakrishna090033_validator-night-shift`, `mohanakrishna090033_proving-ground`
- Build log: [docs/build-log.md](docs/build-log.md)

## How it is built

Tirion is the main tool: it wrote the crew, and it writes every overnight fix. SonarQube Cloud checks the code.

Other AI tools we used:

- **GPT (Astra 6.3)** designed and wrote the [Morning Gathering](docs/morning.html) page.
- **Claude Code** helped plan, review and test the work, and simplified the Morning Gathering page together with Tirion.
