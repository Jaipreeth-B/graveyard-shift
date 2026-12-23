# Morning Gathering

[Download the offline demo](../../docs/morning.html) using GitHub’s **Download raw file** button and open it in a browser. The demo contains the two full nights: December 22 (shown first) and December 19. No server, sign-in or model calls are needed.

## A three-minute tour

1. Watch the 42-second recap. Pause a chapter to open its source.
2. Pick **19 Dec** in the night selector, open **Galaxy of Projects** and choose **Nisha’s Pick**. Open one of the 22 OpenType fixes that were turned down at the same spot to see why. The causes may differ.
3. Try **Would you ship it?** and compare your review with each recorded decision.
4. Press **Save for later** on a fix and open **Saved** to download the handover. Open **Midnight Times** for a one-page PDF. Its lead story and Wanted poster come from the selected night’s records.
5. Pull the sun down in the village. One lantern rises for each project. A brighter lantern means a higher success rate, and each one opens its project.

**Night rewind** follows timestamps in the selected shift. Characters, dialogue, sound and lighting illustrate the records. The recovery tower plays separate recorded drills. The XML example and the report challenge operate on illustrations and synthetic copies. Quiz cases drawn from another shift are labeled. Sound starts off. Reduced motion pauses autoplay.

## Refresh a local report

From the repository root with Python 3.11 or newer, run the following command.

```sh
python3 dashboard/morning/build.py
```

Open `dashboard/morning/Morning.html`. Windows users with Python in their default WSL distribution can double-click `Refresh.cmd`. Each refresh creates a snapshot of available local shifts from December 19 onward. The shift selector defaults to the most recent long shift configured for at least six hours from the evening of December 22, with December 19 as a fallback. Check the shift ID before presenting. To select a specific folder, pass its name as an argument.

```sh
python3 dashboard/morning/build.py 2026-12-19T1623-shift
```

Set `GUILD_ROOT` to read from another crew checkout. Optional local target clones under `~/ns-work` provide candidate diffs. Missing patches are labeled. The workshop includes a [public Validator.js example](https://github.com/MohanaKrishna090033/validator.js/commit/7a1d757a9eabc24d2b1bb8ecbffda5118b5ab6d9). The offline demo reads the edits saved in `edits.json`, so it needs no clones. The source fonts and licenses are in [dashboard/fonts](../fonts).

Local snapshots can include project paths, event messages, source code and identifiers. Keep them private. Pins last until the tab closes or reloads. Save your handover first.

## Evidence and checks

Outcomes follow the recorded shift ledger. Success is proven divided by proven plus turned down (saved as `refused` in the logs). Omega’s teamwork check warns when two agents pass work to each other more than 6 times, which any long night does. The saved report prints FAIL for that warning, and the 1-minute summary explains it next to the result for each fix. The report lists unresolved attempts separately, flags differences with worker receipts and shows the recorded policy version when available. The saved forecast is a separate snapshot. The browser does not re-run tests or SonarQube.

To regenerate the public HTML from a clean checkout, run `python3 dashboard/morning/build.py --demo`. This includes only the two full nights and the edits in `edits.json`, and leaves out the live forecast and the short test runs. `--save-edits` rewrites `edits.json` from the local clones. Review the generated file before publication.

Run `python3 dashboard/morning/test_export.py` for isolated export checks. Browser checks use Node 22, playwright-core and Edge. Set BROWSER_CHANNEL to use another installed Chromium channel. From this directory in a disposable checkout, run the following commands after installing playwright-core locally. The scripts expect the December 19 reference shift.

```sh
python3 build.py 2026-12-19T1623-shift
python3 test_export.py --browser
node isolated.cjs
node tour.cjs
node galaxy.cjs
node recap.cjs
node seven.cjs
node stable-chat.cjs
node check.cjs
node timing.cjs
node village.cjs
node teamwork.cjs
```
