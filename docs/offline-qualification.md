# Offline qualification

The preserved Dec 19 evidence contains a recurring OpenType CPAL pattern: two proven `parseInt` replacements and a shared group of refusals on `src/tables/cpal.mjs` because the same 135-mutant function run left 33 survivors. Historical run files are inputs only; this tooling does not rewrite them, target checkouts, gates, verdicts, or receipts.

Run the reproducible isolated experiment against the local checkout:

```sh
node tools/qualify-opentype.js \
  --repo "$HOME/ns-work/opentype.js" \
  --facts runs/2026-12-19T1623-shift/report-facts.json \
  --out runs/2026-12-20T-offline-cpal/opentype-cpal-qualification.json
```

The experiment reads the 22-record recurring 135-mutant CPAL hold group plus the two later 52-mutant held records (24 held records total), counts repeated occurrences separately, and qualifies every distinct candidate SHA available in the local object database. It first runs the unmodified parent baseline and refuses to produce candidate evidence if that behavioral baseline fails. Each candidate is cloned into a temporary isolated copy, dependencies are copied from the local checkout when present, an independently asserted CPAL color-contract test is injected, the target tests run, and focused Stryker runs on the recorded changed line. The behavioral assertions cover CPAL BGRA decoding, CSS formatting, palette lookup, and `currentColor`; they do not compare a constant against itself. `--all-candidates` is retained as an explicit mode; missing SHAs are recorded as unavailable rather than reconstructed. Use `--no-mutation` for a fast test-only pass.

The receipt records baseline provenance, candidate SHA provenance, test and mutation results, historical-held versus distinct-SHA accounting, unknowns, and the exact command. It is local/offline: no SonarQube, GitHub, Tirion, or target push is used. Candidate SHAs and historical verdicts are never rewritten or declared cleared; this receipt is reconstructed local evidence only. If no candidate SHA is available, the documented fallback is to deduplicate recorded survivor mutations by exact source revision, location, operator, and replacement before executing them; this checkout has candidate SHAs for all 22 held records, so that fallback is not claimed as executed. Behavioral counterexamples and recurring-group/time-budget helpers are in `src/offline/evidence.js`; `npm test` covers them and the CPAL color contract when `~/ns-work/opentype.js` exists.

The existing replay remains the isolated crash-boundary qualification for the proving ground:

```sh
node bin/replay.js --after-push
node bin/replay.js --after-receipt
```

These are separate from historical verdicts and create temporary copies only.
