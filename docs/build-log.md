# Build log (written as we go)

Deadline-aware proof limits now stop new work before the handover reserve, preserve proven landings, and let Day.js Stryker run with Jest coverage analysis off. (written by Tirion)

## 2026-12-22

Shifts now wait for SonarQube to reconnect before counting a connection failure as a crew error. The wait leaves enough time for the morning report, resumes the same checkpoint when the connection returns, and records the lost and returned connection in the incident timeline. (written by Tirion)

Surgeon now tells Tirion to make only the change that the message asks for, and only on the flagged line. Other kinds of problem on that line, and the same problem on other lines, have their own ticket: leave them exactly as they are. (written by Tirion)

Of 148 untried issues, 84 were on lines where no fake bug can be planted, so every try there was wasted. Added the forecast tool, two forecast passes, the forecast-against-result report section, and a clearer `isNaN` rule for Tirion. Tests, the 80% bar, the rule that no fake bug may survive on the changed line, and SonarQube checks did not change. (written by Tirion)

Fixed keep-alive and shift-lock PID reuse by checking crew command identity, and reset the supervisor crash-loop duplicate limit after recorded fix progress. (written by Tirion)

Added Luxon as the 8th target (reserve capacity for the qualifying night). Tests and Stryker pin TZ=America/New_York because Luxon's suite assumes that zone. Qualification on crew 636e397: baseline 1222/1222, 50 eligible S7773 findings, about 21 with direct mutants on the flagged line; one Luna fix (src/impl/digits.js:51) proven and landed on fork staging 9a10321. Lines without direct mutants are expected to be refused by the direct-mutant gate.

FormulaJS added because a daytime forecast (Stryker on the unchanged code, judged with the Prover's own rules) found 45 of 94 candidate lines provable; baseline 572/572 tests; in throwaway copies Luna fixed 3 sample lines, each with 572/572 tests and every planted bug on the changed line caught. Nothing landed on the fork yet. (written by Tirion)

Geodesy was added after counting this rule's issues in about 190 open-source JavaScript projects and measuring the best ones; baseline 1,222/1,222 tests in under a second. The crew's own forecast marks 44 of its 100 issues provable, 37 weak, 16 impossible, and gives no verdict for the 3 on dms.js line 69. An earlier hand count said 56; it was too high because it counted planted bugs that crash the test files as caught, and the Prover leaves those out of the score. With all 100 issues fixed in a throwaway copy the tests still pass when values are converted first (Number.isNaN(Number(x))), and fail when they are not (Number.isNaN(x)). Practice in a copy that cannot push: Luna's fixes for 4 provable issues in 4 files were all proven; the 3 issues on dms.js line 69 were refused, because every planted bug on that line crashes the test files and leaves nothing to score. Known limit: Scout reads the first 500 issues of a project and geodesy has 618, so 2 of the 44 provable issues (dms.js line 115 and latlon-spherical.js line 723) are out of its view. The practice fix for dms.js line 115 used Scout's Web API fallback, which reads every page. Nothing landed on the fork yet. (written by Tirion)

The forecast now marks an issue impossible when every planted bug on its line crashes the tests, because the Prover cannot score those; this skips the 3 issues on geodesy's dms.js line 69, which practice had refused 3 times out of 3; the Prover's rules did not change. (written by Tirion)

On 2026-12-22, Surgeon falsely classified ordinary Tirion result JSON containing numbers such as `429` as a provider limit and stopped when the fallback profile matched the main provider. Limit detection now checks only provider-error fields and requires real limit phrasing, preserving matching evidence in the same-profile fallback reason.

On 2026-12-22, the audit fixes count every real Tirion attempt durably (including drill and failed runs), preserve bounded diagnostics, record no-model attempts, rotate past broken targets, share crew memory across shifts, cap all scanner calls, and keep verified landings proven when receipts or cleanup fail. (written by Tirion)

## 2026-12-21

Added isolated V2 report evaluation cases: truthful control, swapped totals, invented Sonar scan, wrong repository/staging branch, omitted planned crash, and a claimed 90% mutation with a surviving changed-line fault. Each case copies saved history into a unique `/tmp` directory; no `runs/` files or production logs are written. The preserved Dec 19 report is also checked read-only. Added an offline, authored test-writer qualification demo on an independent clamp-score fixture: it runs the baseline twice, requires the injected fault to fail, and runs a hidden bad-behavior check. No live Sonar, automated landing, or model-generated-test claim is involved. Exact commands: `npm test` and `npm run test:coverage`. (written by Tirion)

## 2026-12-21

Added Adaptive Scout as an **observation-only, historical simulation**: before Surgeon, saved completed mutation refusals may produce an idempotent `would-defer` observation for the same exact target/file and method range. It does not affect issue ordering or eligibility and does not change historical `runs/` data or external systems. (written by Tirion)

## 2026-12-20

Added the V2 after-push recovery drill to tokenless `bin/replay.js`: `--after-push` uses a temporary local bare remote plus a persistent fake Sonar receipt, kills the real worker immediately after the successful push and before landing is recorded, then recovers through checkpoint/reconciliation. The audit requires exactly one distinct landed SHA, one receipt, one Surgeon execution and one push; recorded scans are labeled, default replay behavior is unchanged, and no historical runs or real targets are touched. Tests cover receipt persistence/deduplication and fresh replay configuration. (written by Tirion)

Added the V2 judge morning handover: `bin/briefing.js` emits a standalone accessible HTML brief from the preserved Dec 19 report facts and fix-144 state, with the later evidence-gap audit kept separate. Targeted output/evidence tests and coverage were run with logs in unique `/tmp` paths. (written by Tirion)

Historical report memory counts now omit the optional memory block when neither logged memory events nor saved Scout counters exist; logged writes remain deduped and inferred writes are never derived from outcomes. (written by Tirion)

V2 reporting now snapshots effective nonsecret limits and each target's allowed paths in `shift.json`, then audits committed diffs and proposed paths against that saved policy. Unknown targets and missing historical evidence remain explicit instead of borrowing target 1 or current configuration. (written by Tirion)

Integration regression fix after `214019d`: replay now records only the line-11 replacement from verified source commit `2ca8598df7e666b748cf5e561b00615ad3f57a43`, keeps `linesChanged: 2`, and requires successful proof plus landing before reporting success. Replay summaries no longer invent passing, mutation, gate, or step results when stages were not run; they show the saved refusal reason instead. (written by Tirion)

Incident and mitigation: a prior cleanup reverted the local refusal index and removed the untracked `2026-12-20T0008-scout-test`. A recovered, hash-verified `shift.json` confirms exactly two MathJS refusals, so their public Sonar issue identifiers are now preserved as per-target prior refusals in configuration rather than by changing any run. Retry mode bypasses both the shared refusal list and these prior keys, while ledger exclusions remain active. (written by Tirion)

Only the old C1, C2, and B3 fixtures had no direct mutants. After the change, local Mocha and real Stryker on each new fixture caught 3/3 direct mutants and 4/4 method mutants; live B3 Sonar was not rechecked. `214019d` requires direct evidence per added hunk in the intended file with an 80 percent floor. The new replay was verified with 18 tests and 2/2 in 8.8s. (written by Tirion)

Upgrade: crew memory (Future AGI omega-memory) - the crew remembers weak-test files, Tirion's struggles and proven fixes across nights; Scout ranks with it and Surgeon passes notes to Tirion.

Upgrade: coverage-aware Scout. SonarQube's line coverage (via Sonar MCP) decides what Scout picks: tested lines first; untested lines are refused before any Tirion call.

Upgrade: the Chronicler (Tirion as an Omega worker) writes the morning story from saved facts; a number guard rejects any number not in saved state. Teamwork check also reported per fix.

Per-fix teamwork check now runs Omega's review in-process for every fix (no time cap, no unchecked fixes hidden).

V2 step 1: Surgeon captures the staging baseline and validates the final committed -U0 diff after hooks; Prover records and rechecks the exact commit identity, clean checkout, changed ranges and baseline before proof and landing. Stale, moved, oversized or multi-file commits are refused; exact-SHA ff-only landing and replay/crash recovery remain intact. (written by Tirion)

Fix: Scout recall counts are persisted per fix; report and fact-check memory totals now count each per-fix event once, dedupe mirrored writes, and independently verify actual memory records. From Dec 20 Tirion builds on OpenAI via a ChatGPT subscription (gpt-5.6-luna).

## 2026-12-17

Tirion created the project skeleton: README, licence, package.json, .gitignore, SonarQube Cloud configuration, a placeholder `version()` module and its test.

## 2026-12-19

Handover PRs carry each target's own part of the report (GitHub's 65,536-character limit), with a link to the full report.

Safety night 2 (16:23-22:58, 6h35, 5 targets): drill passed, 175 fixes, 69 proven and landed, planned kill recovered with no repeated work. Fixed afterwards: per-target fact-check and handover PRs, clearer restart wording, multi-issue fixes on one line.

Real nights now use all targets by default (config/targets.json).

Dayjs coverage now excludes only the known DST overlap test via one Jest `--testNamePattern` argument; proof tests remain unfiltered. (written by Tirion)

Marked `2026-12-19T2338-scout-test` **INVALID** after an operator error: concurrent Tirion activity disrupted the run; it is excluded from evidence and its directory is absent. (written by Tirion)

Safety night 4: drill passed, 52 fixes proven and landed in 3h06 (validator.js ran out of issues). SonarQube shows S7773 open issues on staging 102 → 36. Fixed afterwards: staging confirmation uses issue counts, crew errors are their own outcome, real retries, Tirion step budget 25, plain-words teamwork result.

Per-target Sonar sources/tests: targets may now set sonarSources and sonarTests (default src/test; exceljs uses lib/spec); clock-in, branch, pull-request and staging scans pass them to the scanner, because every exceljs scan failed with "The folder 'src' does not exist".

exceljs Stryker config: removed mochaOptions.timeout, which Stryker 9.6.1's mocha-runner schema rejects ("must NOT have additional properties"); the drill now always uses allowedPaths src/ so exceljs targets no longer refuse every proving-ground item; Prover's "no readable report" error now includes Stryker's last stderr lines.

drill config now also pins sonarSources src and sonarTests test, so targets with lib/spec Sonar paths (exceljs) no longer fail every proving-ground item at the branch scan.

report fact-check now classifies fixes that ended in a crew error before landing as crew-error fixes (read from the shift ledger), so crew-error runs no longer fail fact-check; Surgeon sets a local git identity in a target clone that has none instead of failing the commit with "Author identity unknown".

exceljs target now runs integration tests in both the target test command and its Stryker mocha spec (unit-only covered 73/99 S7773 issue lines, unit+integration 91/99; combined suite 1078 passing in ~5 s).

Fake-bug test now finds the enclosing method in class-based code (exceljs) and adds a hard rule: every fake bug planted on the changed line itself must be caught, so a fix on an untested line can never pass on the strength of the rest of the method.

Targets: opentype.js added (62 S7773 issues, 61 on tested lines; mocha 12 with Stryker 10.2); exceljs allows 300-line methods for the fake-bug window.

Targets: mathjs added (74 S7773 issues). Its fake-bug test uses Stryker's command runner (full unit suite per fake bug), slower but strict. jsPDF was rejected: its Node tests run the built bundle, not src, so passing tests would not prove a src fix.

## 2026-12-18

Tirion added the SonarQube GitHub Actions workflow (tests + coverage + quality gate).

Tirion built the SonarQube layer (API client + scanner runner) with tests.

npm dependencies (@sonar/scan, @future-agi/omega-core) were installed by the operator because Tirion's sandbox has no network; Tirion wrote and tested the code.

Tirion built Scout (Sonar MCP, read-only, API fallback) and Surgeon (Tirion as an Omega worker under setpriv).

Tirion built Prover (tests, Stryker fake-bug test on the changed lines, SonarQube issue-gone + no-new-issues + gate) and land (ff-only merge to staging, receipts back into SonarQube).

Tirion built the one-fix workflow on Omega (`npm run one-fix`): Scout -> Surgeon/Tirion -> Prover -> staging as four tool steps, with a run folder per run (state.json, log.jsonl in India time, Omega checkpoints for resume, trace.json with the crew's context lease, task and messages) and tests with fake crew members.

Tirion fixed three problems from the first real run (runs/2026-12-18T0008-one-fix): Scout's Sonar MCP reader now sends the `SONARQUBE_ORG` header (SonarQube Cloud refused the call with "Organization is required") and keeps the server's text, minus the token, when a result has `isError`; a Scout fallback to the Web API is no longer silent but returns `fallbackReason` and logs "Scout used the Web API because: ..."; and the Prover now runs a branch scan (issue gone, no new issues against staging) plus a pull-request scan of the same commit (base = staging) and takes the quality gate from the pull request, because SonarQube Cloud gives a new long-lived branch no new-code baseline (gate NONE) and does not support `sonar.newCode.referenceBranch`.

SonarQube's gate caught 2 ReDoS-prone regexes (S8786) and a PATH-dependent command (S4036) in Tirion's crew code; Tirion fixed them.

Milestone 2 started: one fix made crash-safe (Surgeon reuses a committed fix instead of calling Tirion again; landing is check-first; Omega's refusal to repeat an indeterminate step is reconciled against git and SonarQube).

Milestone 2: shift loop with refuse-list, automatic restart supervisor and a labelled kill drill.

Supervisor now runs the crew in its own process group and sweeps leftover child processes after a crash.

SonarQube's gate caught an unhandled promise (S9383) in the new supervisor; Tirion fixed it. First supervised shift: 3 fixes, 1 planned kill, recovered with no repeated work.

Milestone 3 started: the fake-bug test now covers the whole enclosing function, and SonarQube rescans staging after each landing to confirm the issue is closed there (prove slow).

Fire drill: proving ground with 8 SonarQube-flagged traps, 2 safe controls and 3 deliberately bad fixes; the drill fails if any behaviour-changing fix is proven.

Morning report v1: receipts, refusals, drill, incidents, rule scoreboard, fixing-vs-proving time, teamwork check and a fact-check of every number against saved state; handover PR on the fork.

Hard caps: allowed paths (src/ only, never tests/config/manifests), Tirion call cap, 15-minute command cap, Gemini fallback with a $10 budget when the Claude plan runs out; the fire drill runs at clock-in and a failed drill refuses the night.

Correction: from 2026-12-17 14:27 IST the operator's Claude Code was configured to route through a local OmniRoute gateway (model alias 'claude-code-free'). Tirion's 'claude_code' provider uses that Claude Code, so the model that served Tirion's calls from then until 2026-12-18 ~09:50 IST is unverified (not necessarily Claude Opus). From 2026-12-18 ~19:30 IST Tirion runs on Google Gemini (gemini-3.5-flash) with our own API key.

First Milestone 3 shift: the WSL VM restarted mid-drill (unplanned). The crew resumed, found the drill workspace's git repo corrupted by the crash and refused the night, as designed. Fixes: fsync'd state writes, self-healing drill workspace, unplanned crashes shown in the report, a Windows-side keep-alive for real nights.

First full Milestone 3 shift on Gemini: fire drill passed (3/3 traps safe, 3/3 bad fixes caught), 3 fixes proven with 50-79 fake bugs each and confirmed closed on staging, teamwork check ready, fact-check PASS (41 numbers).

Safety night prepared: night settings file for the Windows keep-alive, operator checklist in the README.

Keep-alive fixes found at the first safety night's start: wait for the crew to come up before the WSL call returns; -Hours accepts 6.5.

Safety night 1 stopped after an hour: identical neighbouring SonarQube issues caused false 'still present' refusals and a failed scan was counted as a refusal. Fixed: multiset issue matching against staging; infrastructure failures are crew errors, never refusals; refuse-list cleaned.

Safety night 2 stopped after an hour: Scout's MCP issues carry no line hash, so the multiset match never matched. Fixed: count by rule+file+message; hash only refines when the target has one.

## 2026-12-19

The fire drill caught our own regression: after the hash refinement, deliberately bad fix B3 passed SonarQube's check, so the drill failed and the crew refused safety night 3. Fixed: issue matching counts rule+file+message only; a hash can never make an issue count as gone.

Tirion landed the judge-ready documentation set (README, handover, hackathon brief) and recorded the Dec 19 night run state.

Judge replay works in a fresh clone: node bin/replay.js now installs the repo's own dependencies (npm install --prefer-offline --no-audit --no-fund) when node_modules/@future-agi/omega-core is missing, because a fresh clone failed with ERR_MODULE_NOT_FOUND for @future-agi/omega-core.

Fresh-clone follow-up: the dependency preflight now runs before any src module is imported (ensureRepoDeps moved to a node:path-only module src/drill/replay-deps.js; bin/replay.js loads src modules with dynamic import afterwards), because static imports of src/crew/surgeon.js pulled in @future-agi/omega-core before runSupervisor could install it.

