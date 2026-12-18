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

The supervisor always passes an explicit `--shift-id`, so a restart continues the same shift: an unfinished fix resumes from its last finished step and the deadline never moves. Stop it with Ctrl-C (it does not restart then). Options: `--hours`, `--max-fixes`, `--retry-refused` (try issues refused in earlier shifts again), `--no-staging-scan` (skip the clock-in scan of staging). `npm run shift` runs one crew without the supervisor.

Kill drill (a planned, labelled crash to prove recovery), in a second terminal:

```sh
npm run kill-drill -- --shift-id 2026-12-18T2300-shift --after-event surgeon.fixed --nth 1 --delay-seconds 5
```

It writes a `drill.kill` line into the shift log, then SIGKILLs the crew (never the supervisor), which restarts it.

Where things go (`runs/`):

- `runs/<shiftId>/log.jsonl`: shift, supervisor and drill events (India time); `shift.json`: the ledger and fixed deadline; `done.json`: counts once the shift clocks out; `lock`, `worker.pid`, `supervisor.pid`.
- `runs/<shiftId>/fix-01/`, `fix-02/`, ...: one normal run folder per fix (log.jsonl, state.json, checkpoint, journal, trace).
- `runs/refuse-list.json`: issues refused in any shift, with the reason; later shifts skip them.

## How it is built

Every code change in this repo is written by Tirion and checked by SonarQube Cloud. The build log is in [docs/build-log.md](docs/build-log.md).
