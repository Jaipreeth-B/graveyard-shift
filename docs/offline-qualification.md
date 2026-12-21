# Offline qualification

The preserved Dec 19 evidence contains a recurring OpenType CPAL pattern: two proven `parseInt` replacements and a shared group of refusals on `src/tables/cpal.mjs` because the same 135-mutant function run left 33 survivors. Historical run files are inputs only; this tooling does not rewrite them, target checkouts, gates, verdicts, or receipts.

Run the reproducible isolated experiment against the local checkout:

```sh
node tools/qualify-opentype.js \
  --repo "$HOME/ns-work/opentype.js" \
  --facts runs/2026-12-19T1623-shift/report-facts.json \
  --out /tmp/opentype-cpal-qualification.json
```

The default experiment measures only the two actual CPAL candidate SHAs used by the proven fixes. The resulting receipt is explicitly labeled a reconstructed local experiment, not a replacement for the historical gate or verdict. Each candidate is cloned into a temporary isolated copy, dependencies are copied from the local checkout when present, the target tests run, and focused Stryker runs on the recorded changed line. `--all-candidates` measures every CPAL SHA present in the local object database; missing SHAs are recorded as unknown rather than reconstructed. Use `--no-mutation` for a fast test-only pass.

The receipt records baseline provenance, candidate SHA provenance, test and mutation results, unknowns, and the exact command. It is local/offline: no SonarQube, GitHub, Tirion, or target push is used. Behavioral counterexamples and recurring-group/time-budget helpers are in `src/offline/evidence.js`; `npm test` covers them and the CPAL color contract when `~/ns-work/opentype.js` exists.

The existing replay remains the isolated crash-boundary qualification for the proving ground:

```sh
node bin/replay.js --after-push
node bin/replay.js --after-receipt
```

These are separate from historical verdicts and create temporary copies only.
