# Graveyard Shift

> Fix fast. Prove slow.

Graveyard Shift is an overnight crew of AI agents. It clears SonarQube issues on our public forks of 10 JavaScript libraries, and it only keeps a fix it can prove.

- **Tirion**, Sonar's coding agent, writes every code change.
- **Omega**, Future AGI's agent framework, runs the agents, their hand-offs and their checkpoints (npm packages `@future-agi/omega-core` and `@future-agi/omega-memory`).
- **Stryker** plants small bugs to check that the tests would catch a mistake.
- **SonarQube** must pass before anything reaches the staging branch.

A human approves staging into main. The crew never merges to main, and it never opens pull requests upstream.

Built for the Night Shift hackathon (Sonar + Future AGI).

## Judges / visitors, start here

| What to see | Where |
|---|---|
| The whole story in 3 minutes | [Play the demo video](https://mohanakrishna090033.github.io/graveyard-shift/demo.mp4) |
| What the crew did overnight | [Open the morning report](https://mohanakrishna090033.github.io/graveyard-shift/morning.html) |
| 6 h 20 min with nobody touching it | [Read the December 22 log](runs/2026-12-22T2200-shift/log.jsonl) |
| The quality gate on main | [Open SonarQube Cloud](https://sonarcloud.io/summary/overall?id=MohanaKrishna090033_graveyard-shift&branch=main) |
| Pull the plug yourself, about 10 seconds after installing | `npm ci && node bin/replay.js --after-push` |

Nothing here needs a sign-in or a token.

## Watch the demo

[![Watch the demo video](docs/demo-poster.jpg)](https://mohanakrishna090033.github.io/graveyard-shift/demo.mp4)

**[Play the demo video](https://mohanakrishna090033.github.io/graveyard-shift/demo.mp4)** (2 minutes 59 seconds). It shows Tirion building the crew, the SonarQube gate passing on our main branch, the December 22 night, a real crash and restart, and the morning report. The Tirion session and the crash are replayed from their saved logs. Claude Code edited the video, and an AI voice narrates it.

## See the morning report

**[Open the Morning Gathering](https://mohanakrishna090033.github.io/graveyard-shift/morning.html)**, our interactive morning report. Watch the 42-second recap, open any fix to see its proof, or try to approve one yourself in "Would you ship it?". It shows the December 22 and December 19 nights and needs no sign-in. You can also [refresh it with local data](dashboard/morning/README.md).

## Results

Our two long shifts, counted from the saved run files. Nobody touched the December 22 shift while it ran.

| | [Dec 22](runs/2026-12-22T2200-shift/report.md) | [Dec 19](runs/2026-12-19T1623-shift/report.md) |
|---|---|---|
| Time worked | 6 h 20 min | 6 h 35 min |
| Fixes tried | 134 | 175 |
| **Proven and landed on staging** | **126** | **69** |
| Refused | 8 | 104 |
| Left unfinished | 0 | 2 |
| Success (proven ÷ decided) | 94.0% | 39.9% |
| Closed on staging, confirmed by SonarQube | 123 of 126 | 69 of 69 |
| Crew errors | 2 | 9 |
| Planned kills / unplanned crashes | 0 / 0 | 1 / 0 |

Fix fast, prove slow: of the time the crew spent on fixes on December 22, writing them took 14% and proving them took 86%.

What to know before you trust these numbers:

- **94% is of the fixes the crew tried, not of every issue.** On the afternoon of December 22, a forecast planted bugs in the unfixed code and sorted the 358 issues in the queue into 137 provable, 92 weak and 129 impossible. The crew started with the provable ones.
- **The two nights aren't a like-for-like comparison.** They cover different projects, and December 22 used a newer version of the proof rules.
- **Every fix is for one rule**, [`javascript:S7773`](https://rules.sonarsource.com/javascript/RSPEC-7773/) (use `Number.parseInt` and friends instead of the global versions).
- **Three proven geodesy fixes weren't confirmed.** The report lists them under "Unsure". Later scans in the saved files show what happened. `fix-87` and `fix-113` did close their issues; each closed two at once, and the crew's own check misread that. `fix-109` edited line 365 instead of line 364, so it closed a neighbouring issue and the one it was asked to fix is still open. Both checks are now fixed, and the Prover refuses a fix like `fix-109`.
- **The December 22 report says `Teamwork check: FAIL`.** That is an Omega warning, not a failed fix. Omega flags any pair of agents with more than 6 recorded events, and 134 fixes go well past that. Checked one fix at a time, all 134 pass.

Every earlier night is kept in [`runs/`](runs/README.md) as it happened, including the one where the fire drill caught a safety hole in the crew's own checking code and refused to touch real code.

## Pull the plug

On December 19 we killed the crew on purpose in the middle of the shift. From [`log.jsonl`](runs/2026-12-19T1623-shift/log.jsonl):

| Time (IST) | What happened |
|---|---|
| 17:40:16 | A planned drill killed the crew with SIGKILL, 5 seconds after its 40th finished edit |
| 17:40:16 | The supervisor noticed and scheduled a restart |
| 17:40:28 | The new crew found the old lock and took over |

The crew worked on until 22:58, and no finished Tirion edit was repeated. No kill ran on December 22.

## Try the crash test yourself (no tokens)

```bash
node bin/replay.js --after-push
```

From a fresh clone: `npm ci && node bin/replay.js --after-push`

Runs real tests and Stryker on the fire-drill proving ground, with a recorded fix (no Tirion) and recorded SonarQube results. It kills the crew with SIGKILL right after its first push, before the landing is written down. The crew restarts, finds the push already done and finishes. The `AFTER-PUSH AUDIT` line shows that nothing was done twice: one landed commit, one receipt, one Surgeon run and one push. Needs Node 22+ and npm registry access to install the proving-ground test tools (mocha, Stryker); no SonarQube, GitHub, Future AGI or Gemini credentials and no calls to them. Takes about 9 seconds.

## The crew

```
SonarQube Cloud ──▶ Scout ──▶ Surgeon ──▶ Prover ──▶ night-shift/staging
 (issues)          (reads     (Tirion     (tests →        (fast-forward merge,
                   via MCP)   writes)     Stryker ≥80%    then rescan staging)
                                           → SonarQube gate)
```

- **Scout** reads open SonarQube issues through Sonar's MCP server (read-only tools), plus the Web API when a project has more than the 500 issues one MCP call returns, skipping anything on the refuse-list.
- **Surgeon** hands each fix to **Tirion** running headless as an Omega worker. Tirion may only touch the project's own source files, never tests, config or dependencies.
- **Prover** runs, in order: the target's tests → the fake-bug test (Stryker mutation testing on the whole changed function, at least 80% killed, and none may survive on the changed line) → **SonarQube** (the picked issue itself is gone, no new issues, quality gate OK). It stops at the first failure and the fix is refused.
- A proven fix is fast-forward merged into `night-shift/staging`, and SonarQube rescans staging to confirm the issue closed.
- Every fix the Prover decides on is written back to the issue as a **receipt** (comment + tag `graveyard-shift-fixed` or `graveyard-shift-refused`).
- At clock-out the **morning report** is re-derived from saved state, fact-checked by a separate pass, and becomes the body of a handover pull request on our fork.

**Adaptive Scout only observes by default:** after Scout picks an issue, it may record a `would-defer` signal from three earlier mutation refusals in the same target/file and method range. That signal does not change the order of work. With `--adaptive-scout` it does: Scout moves those issues to the back of the queue and skips a project when its usual proof time no longer fits the night. `scripts/tonight.sh` always turns it on. Neither long night above used it.

Crash safety: Omega checkpoints every step plus a durable tool journal. A supervisor restarts the crew after a kill, and finished work is never repeated — Tirion is never called twice for a fix it already committed.

## Projects and handovers

All 10 are public forks, set up in [`config/targets.json`](config/targets.json). Each has one open pull request from the night branch, waiting for a human. The counts are from December 22.

| Project | Tried | Proven | Refused | Waiting for review |
|---|---:|---:|---:|---|
| [formulajs](https://github.com/MohanaKrishna090033/formulajs) | 47 | 46 | 1 | [Handover](https://github.com/MohanaKrishna090033/formulajs/pull/1) |
| [geodesy](https://github.com/MohanaKrishna090033/geodesy) | 40 | 38 | 2 | [Handover](https://github.com/MohanaKrishna090033/geodesy/pull/1) |
| [luxon](https://github.com/MohanaKrishna090033/luxon) | 19 | 18 | 1 | [Handover](https://github.com/MohanaKrishna090033/luxon/pull/1) |
| [mathjs](https://github.com/MohanaKrishna090033/mathjs) | 12 | 11 | 1 | [Handover](https://github.com/MohanaKrishna090033/mathjs/pull/1) |
| [moment](https://github.com/MohanaKrishna090033/moment) | 9 | 8 | 1 | [Handover](https://github.com/MohanaKrishna090033/moment/pull/1) |
| [validator.js](https://github.com/MohanaKrishna090033/validator.js) | 3 | 3 | 0 | [Handover](https://github.com/MohanaKrishna090033/validator.js/pull/1) |
| [opentype.js](https://github.com/MohanaKrishna090033/opentype.js) | 3 | 2 | 1 | [Handover](https://github.com/MohanaKrishna090033/opentype.js/pull/1) |
| [PapaParse](https://github.com/MohanaKrishna090033/PapaParse) | 1 | 0 | 1 | [Handover](https://github.com/MohanaKrishna090033/PapaParse/pull/1) |
| [exceljs](https://github.com/MohanaKrishna090033/exceljs) | 0 | 0 | 0 | [Handover](https://github.com/MohanaKrishna090033/exceljs/pull/1) |
| [dayjs](https://github.com/MohanaKrishna090033/dayjs) | 0 | 0 | 0 | [Handover](https://github.com/MohanaKrishna090033/dayjs/pull/1) |

The crew picked nothing from exceljs and dayjs on December 22. The exceljs, dayjs and PapaParse pull requests hold fixes from earlier nights.

## Text briefing for December 19

A plain, accessible page made only from the saved December 19 report facts and one refused fix (`fix-144`). It starts no server and needs no credentials:

```sh
node bin/briefing.js > briefing.html
```

## Running a shift

You need:

- Node 22 or newer, then `npm ci`.
- Tirion, signed in to a model provider (`TIRION_BIN` defaults to `~/.local/bin/tirion`).
- The GitHub CLI, signed in to an account that can push to the forks.
- A SonarQube Cloud token in `~/.config/night-shift/sonar-token`. Never commit it.
- A clone of each project in `config/targets.json`, under `~/ns-work`, with its packages installed.

`npm run preflight` checks the setup before a night. It does not read `night.env`, and it expects the model we used on December 22, so pass both:

```sh
TIRION_BUILD_PROVIDER_PROFILE=openai-codex TIRION_MODEL=gpt-5.6-luna npm run preflight
```

```sh
npm run night-shift -- --hours 6.5            # supervisor: runs bin/shift.js and restarts it after a crash
npm run night-shift -- --shift-id 2026-12-18T2300-shift --max-fixes 5 --no-staging-scan
```

The supervisor always passes an explicit `--shift-id`, so a restart continues the same shift: an unfinished fix resumes from its last finished step and the deadline never moves. Stop it with Ctrl-C (it does not restart then). Options: `--hours`, `--max-fixes`, `--retry-refused` (try issues refused in earlier shifts again), `--adaptive-scout` (put issues in often-refused code last), `--no-staging-scan` (skip the clock-in scan of staging), `--drill full|quick|off` (control the clock-in fire drill). `npm run shift` runs one crew without the supervisor.

## Running the real night

To survive host-level WSL VM restarts that kill both the crew and supervisor inside Linux, run the PowerShell keep-alive script from Windows.

Real nights use the 10 projects in `config/targets.json`, unless `TARGETS_JSON` is set. The crew takes turns between projects, provable issues first, until the time is up or nothing is left to pick.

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
   - The handover pull request on each fork is opened or updated.

   Before a shift, run `node bin/forecast.js` in the daytime. It plants fake bugs in today's code and sees whether each project's own tests catch them. The Scout works on provable issues first, weak ones last, and leaves impossible ones alone. The forecast never replaces the proof; the morning report shows forecast against result.

Hard caps protect the night:
- **Allowed paths**: each project's own source files, listed in `config/targets.json` (never tests, config, lockfiles, manifests or `.github/`).
- **Tirion call cap**: 230 calls per shift in our night settings.
- **Command time cap**: 15 minutes per test/mutation/scanner command (covers mathjs Stryker command runner runs up to ~3–6 min).
- **Model and spend**: Tirion can use any provider it is signed in to. A fallback model is optional and capped at $10 by default. December 22 ran every fix on `gpt-5.6-luna` through a ChatGPT login and never used a fallback.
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

Shipped as the one command above (`node bin/replay.js --after-push`), replaying recorded SonarQube results on the proving ground with no tokens. Recorded scans are labeled and never contact SonarQube.

It creates only a temporary local bare Git remote and a persistent fake Sonar receipt, kills the worker immediately after its first successful push, and lets the supervisor recover from the existing checkpoint/reconciliation path. The audit must show one landed SHA, one receipt, one Surgeon execution and one push. Without `--after-push`, the crash comes earlier, while Stryker is testing the fix, and only the proof runs again. `--mode=none` runs the same fix with no crash. [docs/offline-qualification.md](docs/offline-qualification.md) lists the other crash points. `--keep` retains only that run's temporary evidence for inspection.

We checked the crash replay in a fresh clone, and the text briefing above locally. The test-writer qualification is deliberately a toy, test-only workflow: it uses a temporary `clampScore` fixture, checks a proposed test twice, checks a separate behavior-preserving implementation, requires an injected fault to fail with an `AssertionError` showing expected and actual values, and lets an independent hidden test reject a bad candidate. It never edits `src/`, touches `runs/`, or calls a hosted service. The replay, the briefing and the receipts all work without a hosted service.

## Tests and CI

```sh
npm test              # node --test
npm run test:coverage
```

This repo's own SonarQube project (`MohanaKrishna090033_graveyard-shift`) runs in CI with the quality gate on `main`.

## Links

- Crew repo (public, MIT): https://github.com/MohanaKrishna090033/graveyard-shift
- Demo video: https://mohanakrishna090033.github.io/graveyard-shift/demo.mp4
- Morning report: https://mohanakrishna090033.github.io/graveyard-shift/morning.html
- Forks and handover pull requests: see [Projects and handovers](#projects-and-handovers)
- SonarQube Cloud: [this repo's project](https://sonarcloud.io/project/overview?id=MohanaKrishna090033_graveyard-shift). Each fork has its own project in the `mohanakrishna090033` organization.
- Build log: [docs/build-log.md](docs/build-log.md)

## How it is built

Tirion is the main tool: it wrote the crew, and it writes every overnight fix. SonarQube Cloud checks the code.

Other AI tools we used:

- **GPT (Astra 6.3)** designed and wrote the [Morning Gathering](docs/morning.html) page.
- **Claude Code** helped plan, review and test the work. It also reworked the Morning Gathering page, partly with Tirion (plainer words, the interactive village, the sounds and the Midnight Times front page), edited the demo video and updated this README.
