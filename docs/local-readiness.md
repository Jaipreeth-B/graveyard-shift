# Local readiness preflight

Run the read-only check with Node 22:

```sh
source ~/.nvm/nvm.sh                 # if Node is managed by nvm
node --version                       # must be 22 or newer
npm ci --ignore-scripts
npm ci --prefix tools/math-mutation --ignore-scripts
npm run preflight                    # concise human output
npm run preflight -- --json          # machine-readable output
```

The command never starts a shift, calls Sonar, calls a live API, or writes files. It checks target checkout paths from `config/targets.json`, read-only Git status/branch/SHA, target dependencies, the pinned Math.js mutation adapter, local executables, and only the presence of the Sonar token (the secret is never printed). It labels the saved `dashboard/reports/v7-queue.json` counts as a **snapshot**, and reports stale snapshot branch/SHA data separately from unknown live permissions. Missing or blocked local prerequisites, dirty worktrees, and missing or malformed target origins are blockers; stale saved queue identities are warnings, and live permission status remains unknown because no live permission check is performed. A target origin must be available and must be a GitHub HTTPS or SSH origin matching the configured owner/repository; origin URLs and credentials are never printed.

Install the seven authorized target checkouts under the configured paths and grant local access to them. Keep the shell `PATH` able to find Node 22, npm, Git, Tirion, and GitHub CLI. Enter the Sonar token in `SONAR_TOKEN` or the configured token file outside this repository; never put it in tracked config or `night.env`. For Math.js, keep the pinned adapter install at `tools/math-mutation/node_modules` and reproduce it with that directory's `package-lock.json`.

Tirion profiles are portable configuration, not a hardcoded readiness choice. Set both slots explicitly to any non-blank profiles supported by the local Tirion installation, including `openai-codex` or `codex-work`; the primary model must remain `gpt-5.6-luna`:

```sh
export TIRION_BUILD_PROVIDER_PROFILE=openai-codex
export TIRION_MODEL=gpt-5.6-luna
export TIRION_FALLBACK_PROFILE=codex-work
export TIRION_FALLBACK_MODEL=gpt-5.6-luna
npm run preflight
```

`scripts/tonight.sh` supplies portable `openai-codex` / `gpt-5.6-luna` defaults while allowing the four environment overrides above. The preflight checks only that profiles are configured; it does not verify that a profile exists, is authenticated, has quota, or can perform live work. Git write authorization and Sonar authorization remain **UNKNOWN**, and local PASS never proves operational readiness. A fallback using the same provider/profile is not independent. Review live permissions and queue freshness separately, without writing to remotes.

The preflight is intentionally local and reproducible. It does not modify secrets, user configuration, target repositories, `runs/`, reports, verdicts, or verification gates.
