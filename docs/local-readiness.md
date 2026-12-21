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

The command never starts a shift, calls Sonar, calls a live API, or writes files. It checks target checkout paths from `config/targets.json`, read-only Git status/branch/SHA, target dependencies, the pinned Math.js mutation adapter, local executables, and only the presence of the Sonar token (the secret is never printed). It labels the saved `dashboard/reports/v7-queue.json` counts as a **snapshot**, and reports stale snapshot branch/SHA data separately from unknown live permissions. Missing or blocked local prerequisites, dirty worktrees, and stale saved queue identities are blockers; live permission status remains unknown because no live permission check is performed.

Install the seven authorized target checkouts under the configured paths and grant local access to them. Keep the shell `PATH` able to find Node 22, npm, Git, Tirion, and GitHub CLI. Enter the Sonar token in `SONAR_TOKEN` or the configured token file outside this repository; never put it in tracked config or `night.env`. For Math.js, keep the pinned adapter install at `tools/math-mutation/node_modules` and reproduce it with that directory's `package-lock.json`.

The local saved Tirion profile is `codex-work`. Set both slots explicitly, including the required Luna model:

```sh
export TIRION_BUILD_PROVIDER_PROFILE=codex-work
export TIRION_MODEL=gpt-5.6-luna
export TIRION_FALLBACK_PROFILE=codex-work
export TIRION_FALLBACK_MODEL=gpt-5.6-luna
npm run preflight
```

`scripts/tonight.sh` historically defaults both slots to `openai-codex` / `gpt-5.6-luna`; it now preserves those defaults while allowing the four environment overrides above. The preflight distinguishes that default `openai-codex` profile from the local `codex-work` profile and requires `gpt-5.6-luna` for the configured primary model. These checks inspect configuration only and do not claim authentication or quota is verified. A fallback using the same provider/profile is not independent. Review unknown provider quota or permission manually, read-only, before considering the snapshot operationally current.

The preflight is intentionally local and reproducible. It does not modify secrets, user configuration, target repositories, `runs/`, reports, verdicts, or verification gates.
