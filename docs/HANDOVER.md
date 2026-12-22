# Graveyard Shift: full handover (as of Dec 19, 2026, updated after the improvement review)

Paste or attach this file to the new AI assistant. It holds everything needed to carry on. **No secrets are in this file**; it only says where they are stored. Never paste tokens or API keys into a chat.

Dec 19 update from the Windows side: `code/README.md` was refreshed for judges (crew diagram, real night-4 numbers, honest gaps), §7 was checked against `runs/2026-12-19T0010-shift/done.json` and `drill.json`, §8 was rewritten as the ordered improvement plan from the review, and `docs/hackathon-brief.md` gained a submission-readiness map. No crew code was changed from Windows (rule: Tirion writes the code).

---

## 1. What this is

- **Hackathon:** "Night Shift" by Sonar + Future AGI + WeMakeDevs. Hacking runs **Dec 17 00:01 IST → Dec 23 23:59 IST**. Our own target: **submit by Dec 23 18:00 IST**.
- **Team:** `codeM85X7C`: Mohana Krishna (Omega + Tirion side) and Mokshit Sreeram (SonarQube + GitHub side, report, replay, demo, posts).
- **Goal:** win **"Best use of both tools"** plus the **Best Morning Report** bonus.
- **Project:** **Graveyard Shift**: "Fix fast. Prove slow." An overnight AI crew on **Omega** (Future AGI's agent framework) fixes SonarQube issues in an open-source repo while you sleep:
  - **Scout** reads SonarQube issues through **Sonar's MCP server** (read-only tools).
  - **Surgeon** hands each fix to **Tirion** (Sonar's coding agent, run headless as an Omega worker).
  - **Prover** runs: the target's tests → a **fake-bug test** (Stryker mutation testing on the whole changed function, ≥ 80% killed) → **SonarQube** (issue gone, no new issues, quality gate OK via a pull-request analysis). Only then is the fix fast-forward merged into `night-shift/staging`, and SonarQube rescans staging to confirm.
  - **Fire drill** at every clock-in: a proving-ground library with 8 traps (real SonarQube issues whose obvious fix changes behaviour), 2 safe controls and 3 deliberately bad fixes. If any bad fix slips through, the crew refuses to touch real code that night.
  - **Receipts / refusals** are written back into SonarQube (comment + tag `graveyard-shift-fixed` / `graveyard-shift-refused`).
  - **Morning report** (every number from saved state, re-derived by a separate fact-check) becomes the body of a **handover PR** `night-shift/staging → master` on our fork. A human signs it; the crew never merges to main.
  - **Crash safety:** Omega checkpoints + durable tool journal; a supervisor restarts the crew after a kill; a Windows keep-alive restarts everything after a WSL restart; finished work is never repeated (Tirion is never called twice for a committed fix).

## 2. Rules we never break

- **Tirion writes and commits all code in the real repo.** The AI assistant (formerly Claude Code) plans, writes task briefs, reviews, runs the crew and checks results. It does not write crew code itself.
- Never install anything from the `@omega` npm scope; only `@future-agi/*`.
- Never auto-merge to `main`/`master`. Never open PRs upstream (validatorjs). Everything stays on our fork.
- Never fake or pad the 6-hour run log. Label any deliberate kill as a **PLANNED DRILL**. Report unplanned crashes honestly.
- Every number in the morning report comes from saved state, never from a model.
- Don't copy practice-folder code (`~/gs-practice`) into the real repo.
- **Money:** no paid plans, no extra spend. Gemini credits: **max $30 total** (spent so far: **$11.25**, logged in WSL `~/gs-practice/gemini-spend.log`). Ask before exceeding.
- **Secrets:** never in chat, prompts, commits or logs. They live in chmod-600 files (see §4). Commits use the GitHub no-reply email.
- Explain things simply; the owner is learning.

## 3. Machine and environment

- Windows 11 + **WSL2 Ubuntu** (user `krish`). Node **22.24.0** via nvm (`source ~/.nvm/nvm.sh`). WSL clock is UTC; use `TZ=Asia/Kolkata` for India time.
- GitHub CLI `gh` logged in as `MohanaKrishna090033` (`/usr/bin/gh`).
- **Tirion CLI:** `~/.local/bin/tirion`. Headless call used everywhere:
  `TIRION_BUILD_PROVIDER_PROFILE=google tirion --cd <repo> [--in-process] --build-base-model gemini-3.5-flash --access workspace --max-model-requests N --format result-json --quiet --prompt -` (task on stdin).
  - Tirion's sandbox has **no network**: it can't `npm install`, `git push` or call GitHub/SonarQube. The operator does those.
  - **Model:** Tirion now runs on **Google Gemini `gemini-3.5-flash`** (profile `google`, our own key). The `claude_code` profile goes through the owner's Claude Code, which is routed to a local **OmniRoute** gateway (`localhost:20128`, alias `claude-code-free`); when that gateway is down, `claude_code` fails. A correction is in the build log: Tirion calls from Dec 17 14:27 to Dec 18 ~09:50 went through OmniRoute, model unverified.
  - After a WSL restart, Tirion may say a workspace "no longer matches the folder": fix with `tirion workspaces relink <id> <path> --allow-cross-volume` (ids from `tirion workspaces list`).
  - result-json fields: `outcome.status`, `final_text`, `usage.turn.estimated_usd_micros`, `session_id`, `error`. Resume a cut-off session with `--resume <session_id>`.
- **Omega CLI:** `omega` (in nvm's bin). Teamwork check: `omega trace communication-review --trace-file <trace.json> --check [--json]`.
- **Gotcha:** when running WSL commands from Windows tools, `$VAR` inside `wsl.exe ... bash -lc '...'` often gets lost. Put commands in a script file and run `bash <(tr -d "\r" < script.sh)`.

## 4. Where everything lives

| What | Where |
|---|---|
| Crew repo (public, MIT) | WSL `~/graveyard-shift` → https://github.com/MohanaKrishna090033/graveyard-shift (branch `main`) |
| Target fork | WSL `~/ns-work/validator.js` → https://github.com/MohanaKrishna090033/validator.js (fork of validatorjs/validator.js, MIT). Branches `master` and `night-shift/staging` |
| Handover PR | https://github.com/MohanaKrishna090033/validator.js/pull/1 (staging → master, 66 crew commits waiting for a human signature) |
| Drill workspace | WSL `~/ns-work/proving-ground` (disposable; `node_modules` with mocha 10.8.2 + Stryker 9.6.1 installed by the operator; template lives in the crew repo `drill/proving-ground`) |
| SonarQube Cloud org | `mohanakrishna090033` (free plan) |
| SonarQube projects | `MohanaKrishna090033_graveyard-shift` (crew repo, CI gate), `mohanakrishna090033_validator-night-shift` (target), `mohanakrishna090033_proving-ground` (drill), `mohanakrishna090033_gs-practice-validator` and `mohanakrishna090033_gs-trap-probe` (practice, can be deleted) |
| SonarQube token | WSL `~/.config/night-shift/sonar-token` (chmod 600). Also GitHub repo secret `SONAR_TOKEN` on the crew repo (user token; should be swapped for a project analysis token) |
| Night settings (no secrets) | WSL `~/.config/night-shift/night.env` (copy of `config/night.env.example`: Gemini profile/model, `MAX_SHIFT_USD=10`, `MAX_TIRION_CALLS=150`) |
| Sonar MCP | `https://api.sonarcloud.io/mcp`, headers `Authorization: Bearer <token>` + `SONARQUBE_ORG: mohanakrishna090033` |
| Plans and PRD | Windows `D:\claude project\.claude\prds\graveyard-shift.prd.md`, `.claude\plans\graveyard-shift-m0..m3.plan.md` |
| Tirion task briefs + helper scripts | Windows `C:\Users\smoha\AppData\Local\Temp\claude\s\464032258208\scratchpad\` (`tirion-run.sh`, `tirion-task-NN.txt`, `night-watch.sh`, ...). Temporary folder: may be cleared |
| Tirion run logs | WSL `~/gs-practice/tirion-real-logs/` |

## 5. The crew repo (what Tirion built)

Key files in `~/graveyard-shift`:
- `src/config.js`: all settings (env overrides), `isPathAllowed` (only `src/`, never tests/config/manifests/.github, no `..`).
- `src/sonar/client.js`, `src/sonar/scan.js`: SonarQube Web API + `@sonar/scan` runner.
- `src/crew/scout.js` (MCP read-only, API fallback), `surgeon.js` (Tirion under `setpriv --pdeathsig KILL`, reuse of a committed fix after a crash, Gemini fallback on provider limits), `prover.js` (tests → whole-function Stryker → SonarQube branch + PR scans; multiset issue matching by rule+file+message, **never by hash**; check-first `land`; staging confirmation by issue counts).
- `src/workflow/one-fix.js`: Omega workflow `scout_pick → surgeon_fix → prover_prove → prover_land` with checkpoints, context leases, task/handoff messages; Omega-refusal reconcile.
- `src/shift/shift.js`: many fixes per shift, ledger, refuse-list (`runs/refuse-list.json`), lock, clock-in scan, drill at clock-in, caps (Tirion calls, spend, deadline), crew errors (never refusals), report at clock-out. `src/shift/supervisor.js`: restarts after crashes, sweeps leftover processes.
- `src/drill/drill.js` + `drill/` (proving ground, hidden judge, bad fixes, Stryker config).
- `src/report/`: facts, render, fact-check, teamwork, handover PR (gh REST API; `gh pr edit` is broken by GitHub's Projects-classic sunset).
- `bin/`: `one-fix.js`, `shift.js`, `night-shift.js` (supervisor), `kill-drill.js` (labelled planned kill), `drill.js`, `report.js`, `refuse-list.js`.
- `scripts/keep-night-alive.ps1` (Windows loop) + `scripts/night-shift-once.sh` (starts the crew if not running; reads `night.env`).
- `runs/`: every real run, committed as evidence (see `runs/README.md`). `docs/build-log.md`: the honest build trail.
- **161 tests**, `npm test`, `npm run test:coverage`. CI: GitHub Actions + SonarQube gate (green on `c894f8a`).

## 6. How to do things

- **Give Tirion a task:** write a brief (what, where, tests, build-log line, exact commit message, "do not push"), then in WSL:
  `TPROFILE=google TMODEL=gemini-3.5-flash MAXREQ=80 bash tirion-run.sh <brief.txt>` (or call Tirion directly as in §3 with `--cd ~/graveyard-shift`). Then review the diff, run `npm test`, push (`git push origin main`), check CI.
- **Run a short test shift (WSL):** `cd ~/graveyard-shift && source ~/.nvm/nvm.sh && TZ=Asia/Kolkata TIRION_BUILD_PROVIDER_PROFILE=google TIRION_MODEL=gemini-3.5-flash node bin/night-shift.js --shift-id $(date +%Y-%m-%dT%H%M)-shift --max-fixes 3 --drill quick`
- **Run a real night (Windows PowerShell):** charger in, lid open (sleep on AC is already Never). Then:
  `powershell -ExecutionPolicy Bypass -File "\\wsl.localhost\Ubuntu\home\krish\graveyard-shift\scripts\keep-night-alive.ps1" -ShiftId <YYYY-MM-DDTHHMM>-shift -Hours 6.5 -Drill full`
  Watch: `tail -f ~/graveyard-shift/runs/<shift>/console.log`. Stop: close that PowerShell window, then `kill -TERM $(cat runs/<shift>/supervisor.pid)`.
- **Drill alone:** `node bin/drill.js [--only B1,B2,B3]` (bad fixes only = no Tirion cost).
- **Rebuild a report / update the PR:** `node bin/report.js --shift-id <id>` (operator only: needs network).
- **Refuse-list:** `node bin/refuse-list.js list` / `forget --shift <id> --reason-contains <text>`.

## 7. Milestones and status

| # | Milestone | Status |
|---|---|---|
| 0 | Tools proven | Done (Task 5 Tirion SonarQube check and Task 9 omega-memory never done; plan's "Decision" line blank) |
| 1 | One proven fix (Dec 17–18) | **Complete** |
| 2 | Survives the kill (Dec 18) | **Complete**: planned SIGKILL mid-proof, auto-restart, no repeated Tirion call |
| 3 | Trusted night (Dec 19) | **In progress**: every feature built and working; safety night `2026-12-19T0010-shift` (00:10–03:16): drill passed (8/8 traps safe, 2/2 controls proven, 3/3 bad fixes refused), 71 tried → **52 fixes proven and landed**, 16 refused, 3 unfinished (6 crew errors), 0 restarts; SonarQube: S7773 open on staging 102 → 36. **Gaps: only 3h06 (validator.js ran out of allowed issues); staging confirmation recorded 4 true / 47 false of 51; all fixes one rule (S7773)** |
| 4 | Judge-ready (Dec 20, Mokshit lead) | In progress: README polished (Dec 19); replay and evidence verifier implemented; six-boundary replay receipts and CPAL experiment are local evidence; docs/dashboard updated |
| 5 | The real night (Dec 21) | Pending: features frozen; **6.5h main run** with a planned, labelled kill |
| 6 | Submitted (Dec 22–23, 18:00 IST) | Pending: ≤ 3-min demo video, X + LinkedIn posts with tags, feedback form, all links |

Earlier failed/stopped runs are kept honestly in `runs/` (nights 1–3 on Dec 18): night 3 is a demo gem: **the fire drill caught a safety hole in the crew's own checking code (a deliberately bad fix passed) and refused the night before touching real code.**

## 8. Next steps (in order, from the Dec 19 review)

**Before the Dec 21 main night (qualification-critical)**

- Before the daytime shift preparation, run `node bin/forecast.js`; never run it while a shift is running.

1. **Wire in dayjs as the 2nd target** — without it the main night cannot show a ≥ 6h log: validator.js ran out of allowed issues at 3h06. Steps:
   - Fork dayjs → `MohanaKrishna090033/dayjs`; SonarQube project (manual, public, long-lived branch regex `(master|night-shift/.*)` or the dev branch name, automatic analysis off); create `night-shift/staging`; operator installs deps + Jest + `@stryker-mutator/jest-runner`; check SonarQube actually flags enough allowed-rule issues on staging first.
   - Make the crew config multi-target: Scout moves to target 2 when target 1 has no allowed issues left; the shift ledger records which target each fix belongs to. Env keys for the second target sit next to the first (no secrets in `night.env`).
   - Known baseline: one dayjs test always fails on daylight-saving — exclude it or record it as a known baseline failure.
2. **Judge replay command** — one command, no tokens, clearly labelled REPLAY (PRD MVP, M4): pull-the-plug test on the proving ground with no SonarQube / model / GitHub credentials. Spec for Tirion:
   - `bin/replay.js` + `src/drill/replay.js` + tests. Builds the proving-ground workspace from `drill/proving-ground/` into a temp dir and runs `npm install` there (the template's `package.json` declares no dependencies today — pin `mocha` and `@stryker-mutator/core`, `@stryker-mutator/mocha-runner` as devDependencies so Node-only judges can run it).
   - Injects local stubs for the SonarQube steps (scan + client) and a tokenless proving path; runs a fix/trap through tests + Stryker, SIGKILLs the worker mid-proof, restarts, and shows the finished step is not repeated. Every line and the run dir (`runs/<ts>-replay/`) is labelled REPLAY; never touches the real target repo or SonarQube.
   - Done when: run once in WSL with `SONAR_TOKEN`, `FI_*`, `GEMINI_*`/Tirion profile all unset and it still passes; README's "Judge replay" section then gets the real command. Until then README says it is in progress.
3. **Staging confirmation (4 of 51 recorded, 47 false)** — first find out whether it is SonarQube scan lag or a real failure: retry the staging rescan with backoff until the issue count updates or a deadline passes, and log wait time + result. If the platform lag outlasts the window, record "pending rescan" instead of false. Keep the morning report stating the real number; never pad the receipt table.
4. **Trap T6 weak tests** — the trap's own tests are weak, causing an over-cautious refusal (T6 `safe-refused`, not a slip). Strengthen the template test so the drill has no asterisk.

**M4 — judge-ready (Dec 20, Mokshit lead)**

5. **Future AGI account** (owner): free plan. Then U1: Omega's built-in exporter, env `FI_API_KEY`, `FI_SECRET_KEY` (in a chmod-600 file), `FI_PROJECT_NAME=graveyard-shift`, `OMEGA_AGENTS_TRACE=fi`; U3: a Future AGI evaluation that checks the report against saved state (fact-check's return value is the hook).
6. **Morning report delivery (bonus)** — render the existing fact-checked `report.md` to a Discord (or Slack) webhook next to the handover PR; "What needs you" stays first. No new numbers, same saved-state source.
7. Build-log screenshots and a demo dry run (≤ 3:00, story in §9).

**Quality of the story (after the above, if time)**

8. **Multi-rule spread** — let Scout pick across rules, not only S7773, so "SonarQube decides what to fix" is more convincing.
9. **Classify refusals** — weak-tests vs scan-staleness vs behaviour risk; optionally leave a "these tests need strengthening" note in the refusal comment. Turns 16 refusals from noise into a feature.
10. **Crew errors on big functions** (`recovery_exhausted` / `step_limit`) — a "big function" path (larger step budget or narrowing to the issue's line range) to push the 6 crew errors toward zero.

Also small: commit the updated `runs/refuse-list.json` (uncommitted, holds night 4's genuine refusals); swap the CI `SONAR_TOKEN` for a project analysis token; the teamwork check reads "blocked" whenever any Tirion hand-off fails (Omega has no "resolved" concept), so fewer Tirion give-ups help (step budget now 25).

Then: the Dec 21 main night with a PLANNED DRILL kill, then the demo and submission.

## 9. Demo story (≤ 3:00)

0:00 problem + pitch ("Everyone's AI can fix code. Ours proves it.") → 0:20 Tirion building our repo, SonarQube catching Tirion's own code (it did: ReDoS regexes, PATH lookup, unhandled promise) → 0:50 **The Drill** (traps caught, "Drill passed") → 1:20 one fix end to end with its receipt → 1:50 **The Kill** (pull the plug mid-proof; restart; "Fix already done, not calling Tirion again, re-running the proof only") → 2:25 **The Receipt** (morning report PR, refusals, fixing vs proving time, SonarQube comments, teamwork check, fact-check, Future AGI dashboard) → 2:50 links.
