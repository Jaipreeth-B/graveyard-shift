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

The receipt records baseline provenance, candidate SHA provenance, native-only versus added-contract versus combined test counts, mutation results, historical-held versus distinct-SHA accounting, unknowns, and the exact command. The executed two-revision receipt `runs/2026-12-21T-offline-cpal/opentype-cpal-two-revisions.json` independently tested `1cca9bdbe75872d618d00ad591d303bb28cc5286` and `61418db539c287f7a4a83ca6dce87310ad47e86f` against the same recorded alpha division-to-multiplication mutation: both native suites missed it, both added contracts caught it, both baselines and combined suites passed (360 baseline/candidate, 355 native, 5 added). Historical accounting remains separate: 24 held records (22 at 135 mutants, 2 at 52), 2 distinct candidate SHAs; no historical hold is cleared. The old `sharedQualifiedTests` field is retained for compatibility but is not the test delta: use each candidate's measured `nativeTests`, `addedBehaviorTests`, and `testDelta.addedBehaviorDelta`. Stryker's `file:start-end` filter uses location containment: a mutant whose full location crosses the one-line range is excluded, so a zero direct result is not evidence that the source has no mutants. The qualifier therefore records `mutationEvidence.direct` separately and, only for a zero direct result, executes the enclosing CPAL function as `mutationEvidence.wider`; wider raw mutants are diagnostic and cannot satisfy the direct-evidence policy. It is local/offline: no SonarQube, GitHub, Tirion, or target push is used. Candidate SHAs and historical verdicts are never rewritten or declared cleared; this receipt is reconstructed local evidence only. If no candidate SHA is available, the documented fallback is to deduplicate recorded survivor mutations by exact source revision, location, operator, and replacement before executing them; this checkout has candidate SHAs for all 22 held records, so that fallback remains unsupported and unexecuted. Behavioral counterexamples and recurring-group/time-budget helpers are in `src/offline/evidence.js`; `npm test` covers them and the CPAL color contract when `~/ns-work/opentype.js` exists.

## Final candidate-1cca9bd investigation

The final receipt is `runs/2026-12-21T-offline-cpal/opentype-cpal-final.json`, chronologically after the older reconstructed receipt. It records a deterministic replay on actual candidate `1cca9bdbe75872d618d00ad591d303bb28cc5286`, line 254, replacing the exact historical ArithmeticOperator expression `Number.parseFloat(matches[5]) / (matches[6] ? 100 : 1)` with `Number.parseFloat(matches[5]) * (matches[6] ? 100 : 1)` in isolated copies of the candidate source. The native suite and the added contract are executed separately and together, with stdout/stderr preserved in the receipt: native tests miss the faulty expression, while the independently asserted HSLA `50%`, `25%`, and `80%` alpha cases catch it. This is measured behavioral evidence, not a Stryker verdict or a changed historical verdict.

The eight strategic improvements are the root-cause discovery, shared tests, interactive verification, review modes, behavioral counterexamples, crash laboratory, nightly metrics, receipts, and measured limits. They are product-level improvements, not eight alpha-specific claims. This receipt applies the relevant evidence rules: direct line mutants and wider fallback mutants are retained separately, a wider fallback is diagnostic only and cannot satisfy direct evidence, and the exact survivor replay remains behavioral evidence rather than a Sonar gate, mutation score, or historical hold clearance.

The additive offline evidence command builds a local receipt without changing historical run files:

```sh
node bin/offline-evidence.js runs/2026-12-19T1623-shift/report-facts.json /tmp/graveyard-shift-receipt.json
```

The receipt includes recurring groups keyed by target, source revision, file, changed range, operator, location, and replacement; shared test evidence; 1/5/15-minute review queues; six independent tamper cases; precise saved-fact metrics; raw verification pointers; policy and provenance; and explicit historical limitations. `Timeout`, `Killed`, command failure, and zero-mutant outcomes remain separate. The dashboard exposes the same local metrics and a downloadable receipt. These are measured only from the files named in the receipt; they do not clear a historical hold or replace a full target gate.

## Recovery laboratory matrix

The isolated replay now exercises every boundary through the real Omega workflow, recorded Sonar client, local bare Git remote, and supervisor SIGKILL recovery. `--mode` injects one kill, then the supervisor resumes the same run; the uninterrupted `--mode=none` baseline is also recorded. Each run writes `runs/replay-evidence/<mode>/receipt.json` plus raw state/log/receipt files. A recovered run is verified only when it lands, has one commit/push/receipt where applicable, and its kill marker is present.

| Mode | Injection boundary | Recovery assertion |
|---|---|---|
| `issue-selection` | before Scout returns the issue | selection is replayed; one final fix |
| `after-surgeon` | after durable `surgeon_fix` state | Surgeon step is not repeated; proof resumes |
| `during-mutation` | before the real Stryker worker starts | proof reruns honestly from the durable fix |
| `after-sonar` | after recorded Sonar verification | proof reruns; landing receipt remains single |
| `after-push` | after simulated local staging push | no duplicate push or commit; receipt is completed |
| `after-receipt` | after the first durable receipt write | receipt is deduplicated and landing completes |

Run all six without launching a night shift:

```sh
for mode in issue-selection after-surgeon during-mutation after-sonar after-push after-receipt; do node bin/replay.js --mode="$mode"; done
```

The independent on-disk verifier loads the receipt, raw pointers, facts, and (when supplied) the checkout's actual Git HEAD; it rejects traversal, swapped commits/scans, corrupted counts, hidden crashes, and duplicate receipts. Missing evidence is `unknown`, not verified:

```sh
node bin/offline-evidence.js --verify runs/<run>/receipt.json runs/<run>
```

The scheduler's persisted Omega memory plan gives repeated weak-test regions a recorded `defer-for-test-investigation` decision only for the same source revision and policy. A new source revision or fresh evidence invalidates that decision. Target selection remains the existing round-robin/resume ledger, so learning cannot starve a target.

The existing replay remains the isolated crash-boundary qualification for the proving ground:

```sh
node bin/replay.js --after-push
node bin/replay.js --after-receipt
```

These are separate from historical verdicts and create temporary copies only. The completed runs are preserved under `runs/replay-evidence/after-push/` and `runs/replay-evidence/after-receipt/`; each has its state, event log, receipt and push audit. Both measured 18 passing tests, 2/2 fake bugs killed, one push, one receipt, one surgeon execution and recorded gate `OK` at the intended kill boundary.
