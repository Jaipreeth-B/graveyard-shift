# Runtime deep audit

Date: 2026-12-22

## Scope and safety

This audit was performed on branch `audit/deep-runtime` in `/home/krish/gs-deep-audit`, created from `main` at `64d260f`. No night shift was run. The original checkout `/home/krish/graveyard-shift` was left untouched, including its dirty `runs/` evidence. The requested `runs/2026-12-22T0332-shift/` was inspected read-only; only shift metadata and event names were used, and no secrets were printed.

The Tirion-authored `docs/HANDOVER.md` was used as the runtime and safety reference. The audit traced provider handling, resume/checkpoints, Git validation/landing, Sonar task and gate identity, staging receipts, safety gates, scheduler rotation and caps, reporting, supervisor/keepalive, source-scoped memory, and saved evidence.

## Independently verified defect and fix

### Quoted diagnostic text falsely triggered provider fallback (fixed)

`src/crew/surgeon.js:isProviderLimit` matched quota phrases anywhere in a string. A normal diagnostic such as `The diagnostic example 'quota exceeded' is not a provider response` therefore returned `true`. The same happened for prose containing an illustrative JSON error. In the real Surgeon path, this evidence can classify an ordinary failed Tirion run as a provider limit and switch to the fallback provider (or stop with `no model available` when profiles are identical).

Reproduction used the exported normal parser entry point before the fix:

```text
isProviderLimit("The diagnostic example 'quota exceeded' is not a provider response") === true
```

The fix parses complete JSON responses recursively first (preserving structured HTTP 429 handling), then removes quoted spans before matching unstructured prose. Regression tests cover quoted quota and quoted `too many requests` examples, while existing tests cover real structured 429 responses, provider-limit wording, and ordinary numeric 429 false positives.

## Verification

- Focused regression suite: `node --test test/crew-surgeon.test.js` — passed, 26 tests.
- Full `npm test && npm run test:coverage` — passed (296 tests; coverage completed, 88.27% lines overall).
- No target repository was accessed or modified.

## Unresolved risks / not claimed as bugs

- Live provider 429/fallback behavior was not exercised against a provider, because that would require a real night/provider call and could spend money. Structured-response behavior is covered by deterministic tests.
- Sonar Cloud task/gate binding and remote staging confirmation were inspected but not live-tested; no defect is claimed without a reproducible local failure.
- Git race protection was inspected: the land path validates the captured commit parent/diff, checks the fix branch identity, requires staging to remain at the captured baseline before fast-forward merge, and uses fast-forward push. A remote race can still reject a push; this is a safe failure, not a verified defect.
- The preserved 2026-12-22T0332 run had `clockedIn: false`, zero Tirion calls/spend, and only startup/coverage/supervisor-stop events in the inspected metadata. This audit does not reinterpret that incomplete run as a successful night.
