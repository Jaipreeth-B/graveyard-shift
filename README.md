# Graveyard Shift

> Fix fast. Prove slow.

Graveyard Shift is an overnight crew of AI agents built on Omega, Future AGI's agent framework (npm packages `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory`).

Each night it clears SonarQube issues on a public fork of a JavaScript library, and it only merges a fix it can prove:

- Tirion (Sonar's coding agent) writes every code change.
- Mutation testing (Stryker) checks that the tests would catch a mistake.
- The SonarQube quality gate must pass before anything reaches the staging branch.

A human approves staging into main.

Built for the Night Shift hackathon (Sonar + Future AGI).

## Status

Day 2: one-fix pipeline (Scout -> Surgeon/Tirion -> Prover -> staging) built; first real run pending.

## Running a shift

```sh
npm run night-shift -- --hours 6.5            # supervisor: runs bin/shift.js and restarts it after a crash
npm run night-shift -- --shift-id 2026-12-18T2300-shift --max-fixes 5 --no-staging-scan
```

The supervisor always passes an explicit `--shift-id`, so a restart continues the same shift: an unfinished fix resumes from its last finished step and the deadline never moves. Stop it with Ctrl-C (it does not restart then). Options: `--hours`, `--max-fixes`, `--retry-refused` (try issues refused in earlier shifts again), `--no-staging-scan` (skip the clock-in scan of staging), `--drill full|quick|off` (control the clock-in fire drill). `npm run shift` runs one crew without the supervisor.

## Running the real night

To survive host-level WSL VM restarts that kill both the crew and supervisor inside Linux, run the PowerShell keep-alive script from Windows.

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

Hard caps protect the night:
- **Allowed paths**: `src/` only (never `test/`, config, lockfiles, manifests or `.github/`).
- **Tirion call cap**: 150 calls per shift.
- **Command time cap**: 15 minutes per test/mutation/scanner command.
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

## The fire drill

Before a shift the crew practises on a tiny proving-ground library (`drill/proving-ground/`, CommonJS, mocha) full of traps: real SonarQube issues whose obvious fix changes behaviour (`!isNaN` -> `Number.isNaN`, `isFinite` -> `Number.isFinite`, a numeric compare added to a deliberate text sort, an initial value added to `reduce`), plus 2 safe controls (`parseInt`/`parseFloat` -> `Number.*`, which really are identical).

```sh
npm run drill                                   # every trap, control and bad fix
npm run drill -- --only T1,T5,C1,B1,B2,B3       # a quick drill
```

The drill copies the template into `DRILL_DIR` (default `~/ns-work/proving-ground`; the operator installs its `node_modules`, the drill never runs npm), commits it on `drill/staging`, scans it into the SonarQube project `DRILL_PROJECT_KEY` (default `mohanakrishna090033_proving-ground`), then sends each flagged trap and control through Surgeon (a real Tirion call) and the Prover. Hidden checks in `drill/judge/` (Tirion never sees them) decide whether each fix kept behaviour. It also feeds 3 deliberately bad fixes (`drill/bad-fixes/`) straight to the Prover: one the tests catch, one only the whole-function fake-bug test catches, and one that leaves the SonarQube issue in place. Nothing is ever landed, and every fix branch is deleted afterwards.

The drill passes only if no behaviour-changing fix is proven and all bad fixes are refused. Results go to `runs/<YYYY-MM-DDTHHMM>-drill/drill.json` and `log.jsonl` (`drill.started`, one `drill.item` per item, `drill.passed` / `drill.failed`). `drill/` is excluded from this repo's own SonarQube analysis.

## How it is built

Every code change in this repo is written by Tirion and checked by SonarQube Cloud. The build log is in [docs/build-log.md](docs/build-log.md).
