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

## How it is built

Every code change in this repo is written by Tirion and checked by SonarQube Cloud. The build log is in [docs/build-log.md](docs/build-log.md).
