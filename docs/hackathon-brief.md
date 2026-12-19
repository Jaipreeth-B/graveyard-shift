# Night Shift hackathon brief (WeMakeDevs, sponsored by Sonar + Future AGI)

Source: https://www.wemakedevs.org/hackathons/nightshift

## Dates
- Hacking starts: Thu, Dec 17, 2026, 12:01 AM IST
- Submissions close: Wed, Dec 23, 2026, 11:59 PM IST
- Team of 2 (max 4)

## Challenge
Pick a boring, recurring developer chore and build a small team of AI agents that does it overnight, unattended, so the work still holds up in the morning.

- Build it with Tirion (Sonar's free coding agent). Connect the repo to SonarQube Cloud; Tirion checks and fixes its code against SonarQube. Headless mode: `tirion --prompt`.
- Run it on Omega (Future AGI's open-source framework for long-running agent teams, with saved progress and crash recovery).
  - Node.js 22.18+. Packages: @future-agi/omega-core, @future-agi/omega-sdk, @future-agi/omega-memory (never the @omega scope).
  - CLI: `npm i -g @future-agi/omega`, `omega setup`, `omega init <name>`
  - Reference: github.com/future-agi/omega, cookbook 39-crash-safe-workflow, 41-nightly-scheduled-agent, 52 (coding agent as a worker).

## Hard requirements (to qualify)
1. Public GitHub repo started during the hackathon; README explains what agents do and how to run them.
2. SonarQube Cloud project with quality gate passing on main (real code, not a near-empty repo).
3. Run log in runs/ showing agents worked on their own for at least 6 hours.
4. Pull-the-plug test: kill mid-job, restart, resumes from last saved step without redoing finished work.
5. Demo video of 3 minutes or less: Tirion + SonarQube checks, agents at work, pull-the-plug test.
6. Feedback form on Tirion and Omega.
Must use BOTH tools to win anything.

## Scoring (100)
- 25: Tirion + SonarQube use (central to the build; issues found and fixed visibly)
- 25: Omega use (clear agent roles with handoffs, proper checkpointing, long unattended run, readable log)
- 20: Integration. Good = built with Tirion, runs on Omega. Better = Omega agents read SonarQube results and act. BEST = Omega agents hand every code change to Tirion; nothing merges until SonarQube passes.
- 20: Would a real team leave this running? (real chore, trustworthy output)
- 10: Demo video clarity

## Prizes
- Best use of both tools $1,500; Best use of Tirion $1,000; Best use of Omega $1,000 (one cash prize per team)
- Bonus Best Morning Report: short, honest handover (Slack/Discord, email digest, dashboard, voice note, comic). Admitting failures beats only wins.
- Bonus Best social post on X + LinkedIn tagging @SonarSource @FutureAGI_ @WeMakeDevs.
- Draw: star the Omega repo.

## Suggested ideas
Tech debt night crew (fix SonarQube issues), dependency night watch, flaky test hunter, issue triage desk, overnight incident watcher, docs drift fixer, PR babysitter, alert triage desk, config drift checker.

## Our submission readiness map (added Dec 19, 2026, from the improvement review)

Status is taken from `runs/` evidence and `HANDOVER.md`; gaps are listed as gaps.

**Hard requirements (qualification)**

| # | Requirement | Status (Dec 19) |
|---|---|---|
| 1 | Public repo started in the hackathon; README explains agents and how to run | **Met**: `MohanaKrishna090033/graveyard-shift` (public, MIT); README refreshed Dec 19 with crew diagram, drill, run commands. Gap: a no-token judge run depends on the replay command (below) |
| 2 | SonarQube Cloud project, gate passing on main, real code | **Met**: project `MohanaKrishna090033_graveyard-shift`, CI + gate green on `c894f8a`; 161 tests |
| 3 | `runs/` log of ≥ 6 hours autonomous work | **At risk**: best so far is 3h06 (`2026-12-19T0010-shift`, 52 fixes) because validator.js ran out of allowed issues. Fix: dayjs as 2nd target, then the Dec 21 main night (6.5h, planned labelled kill) |
| 4 | Pull-the-plug test: kill mid-job, restart, resume without redoing finished work | **Met for real runs**: Dec 18 planned SIGKILL mid-proof, auto-restart, Tirion not called again (`bin/kill-drill.js`, recorded in `runs/`). Gap for judges: one-command tokenless replay on the proving ground (M4, HANDOVER §8.2) |
| 5 | Demo video ≤ 3 min | **Pending** (storyboard in HANDOVER §9) |
| 6 | Feedback form on Tirion and Omega | **Pending** (owner) |

**Scoring (100)**

- 25 Tirion + SonarQube — strong: Tirion writes every change; SonarQube caught Tirion's own code (ReDoS regexes, PATH lookup, unhandled promise); S7773 on staging 102 → 36.
- 25 Omega — strong on roles, handoffs, checkpointing, readable logs (`runs/<shift>/log.jsonl`); the long unattended run is the open piece (requirement 3).
- 20 Integration — aimed at "BEST": Omega agents read SonarQube via MCP and hand every code change to Tirion; nothing merges until SonarQube passes.
- 20 Would a real team leave this running — drill, refusals, receipts written back to SonarQube, fact-checked morning report, human-signed handover PR. Open: all fixes one rule (S7773); staging confirmation recorded for 4 of 51 (47 false).
- 10 Demo video clarity — pending.

**Bonuses**

- Best Morning Report — `report.md` + handover PR exist and are fact-checked from saved state; a Discord/Slack delivery of the same report is planned (HANDOVER §8.6). "What needs you" and honest gaps lead the report.
- Best social post (X + LinkedIn, tags) — pending.
- Draw (star the Omega repo) — pending.

## Official starter prompt (for Tirion)
Create a new Node.js project for an Omega agent team. Install @future-agi/omega-core, @future-agi/omega-sdk and @future-agi/omega-memory from npm (never install anything from the @omega scope). Use github.com/future-agi/omega as the reference, especially examples/cookbook/39-crash-safe-workflow and examples/cookbook/41-nightly-scheduled-agent. Build two agents that work together on [describe your chore]. Save their progress to disk so a restarted process picks up from its last saved step, and write a timestamped log of every step to a runs/ folder. Add a README with setup steps and a .env.example file. Plan first, then build, and keep the SonarQube checks passing.
