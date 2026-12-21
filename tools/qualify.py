#!/usr/bin/env python3
"""Offline qualification for recorded ExcelJS survivor families.

This generator only executes fixed, reviewable tests below. Survivor replacement
text is read for matching and is never interpolated into executable code.
Example:
  python3 tools/qualify.py --exceljs /path/to/exceljs --out reports/test-lab-v5
"""
from __future__ import annotations

import argparse
import json
import subprocess as sp
import tempfile
from collections import Counter
from pathlib import Path

RECIPES = (
    {
        "file": "lib/xlsx/xform/sheet/page-margins-xform.js",
        "commit": "7bd0c5e91088b3f9b838a8eca3be95d49b36c531",
        "line": 29,
        "pattern": "node.attributes.left || 0.7",
        "mutant": "node.attributes.left && 0.7",
        "body": """const parser = new Parser()
parser.parseOpen({name: 'pageMargins', attributes: {left: '0.25'}})
assert.equal(parser.model.left, 0.25)
parser.parseOpen({name: 'pageMargins', attributes: {}})
assert.equal(parser.model.left, 0.7)""",
        "actual": 0.7,
        "expected": 0.25,
    },
    {
        "file": "lib/xlsx/xform/simple/integer-xform.js",
        "commit": "bea23979d70c0999b145077b1fc116fd04a81905",
        "line": 51,
        "pattern": "''",
        "mutant": '"Stryker was here!"',
        "body": """const {Readable} = require('node:stream')
const parse = xml => new Parser({tag: 'integer'}).parseStream(Readable.from([Buffer.from(xml)]))
assert.equal(await parse('<integer>42</integer>'), 42)
assert.equal(await parse('<integer>4<!--split-->2</integer>'), 42)""",
        "actual": 4,
        "expected": 42,
    },
    {
        "file": "lib/xlsx/xform/sheet/header-footer-xform.js",
        "commit": "2634c05cdb2796b1d8de3b3c31b524599b1a21f6",
        "line": 65,
        "pattern": "Number.parseInt(node.attributes.differentOddEven, 0) === 1",
        "mutant": "true",
        "body": """const parser = new Parser()
parser.parseOpen({name: 'headerFooter', attributes: {differentOddEven: '0'}})
assert.equal(parser.model.differentOddEven, false)
parser.parseOpen({name: 'headerFooter', attributes: {differentOddEven: '1'}})
assert.equal(parser.model.differentOddEven, true)""",
        "actual": True,
        "expected": False,
    },
)


def require(condition: bool, reason: str) -> None:
    if not condition:
        raise RuntimeError(reason)


def run(command: list[str], cwd: Path, **options) -> sp.CompletedProcess:
    return sp.run(command, cwd=cwd, check=True, timeout=150, **options)


def format_spec(recipe: dict) -> str:
    """Format the fixed review test; recipe text is never treated as code input."""
    return f"""const assert = require('node:assert/strict')
const Parser = require('./{recipe['file']}')
it('protects {recipe['file']} line {recipe['line']}', async () => {{
 {recipe['body']}
}})
"""


def load_recorded_cases(run_dir: Path) -> list[dict]:
    by_file = {recipe["file"]: recipe for recipe in RECIPES}
    cases = []
    for state_path in sorted(run_dir.glob("fix-*/state.json")):
        state = json.loads(state_path.read_text())
        steps = state.get("steps", {})
        fix = steps.get("surgeon_fix") or {}
        mutation = ((steps.get("prover_prove") or {}).get("evidence") or {}).get("mutation") or {}
        recipe = by_file.get(fix.get("file"))
        changed = (fix.get("changedRange") or [])
        changed_line = mutation.get("changedLine") or {}
        if (recipe and fix.get("commit") == recipe["commit"] and changed == [recipe["line"], recipe["line"]]
                and changed_line.get("survived", 0) > 0):
            survivors = mutation.get("survivors") or []
            require(any(s.get("file") == recipe["file"] and s.get("line") == recipe["line"]
                        and s.get("replacement") == recipe["mutant"] for s in survivors),
                    f"survivor mismatch for {state_path.parent.name}")
            cases.append({"id": state_path.parent.name, "recipe": recipe, "fix": fix, "mutation": mutation})
    return cases


def qualify_case(case: dict, exceljs: Path, out: Path) -> dict:
    recipe = case["recipe"]
    with tempfile.TemporaryDirectory(prefix="gs-qualify-") as temporary:
        work = Path(temporary)
        with (work / "lib.tar").open("wb") as archive:
            run(["git", "-C", str(exceljs), "archive", recipe["commit"], "lib"], cwd=work, stdout=archive)
        run(["tar", "-xf", "lib.tar"], cwd=work)
        (work / "node_modules").symlink_to(exceljs / "node_modules")
        source = work / recipe["file"]
        candidate = source.read_text()
        original = sp.check_output(["git", "-C", str(exceljs), "show", recipe["commit"] + "^:" + recipe["file"]]).decode()
        lines = candidate.splitlines(True)
        require(lines[recipe["line"] - 1].count(recipe["pattern"]) == 1, f"ambiguous mutation for {case['id']}")
        lines[recipe["line"] - 1] = lines[recipe["line"] - 1].replace(recipe["pattern"], recipe["mutant"])
        spec = format_spec(recipe)
        (work / "spec.cjs").write_text(spec)
        (work / "verify.cjs").write_text(f"""let count = 0
global.it = (_, fn) => {{ count += 1; global.result = fn() }}
require('./spec.cjs')
const assert = require('node:assert/strict')
assert.equal(count, 1)
;(async () => {{
 if (process.argv[2] === 'fault') await assert.rejects(global.result, {{code: 'ERR_ASSERTION', actual: {json.dumps(recipe['actual'])}, expected: {json.dumps(recipe['expected'])}}})
 else await global.result
 console.log('checked')
}})()
""")
        (work / "package.json").write_text('{"name":"gs-lab","version":"1.0.0"}')
        for label, source_text, repeats in (("original", original, 3), ("fault", "".join(lines), 1), ("candidate", candidate, 3)):
            source.write_text(source_text)
            for _ in range(repeats):
                result = run(["node", "verify.cjs", label], cwd=work, capture_output=True)
                require(result.stdout.strip() == b"checked", f"no result for {case['id']} ({label})")
        config = {"mutate": [f"{recipe['file']}:{recipe['line']}-{recipe['line']}"], "testRunner": "mocha",
                  "mochaOptions": {"spec": ["spec.cjs"]}, "reporters": ["json"], "concurrency": 1,
                  "coverageAnalysis": "perTest"}
        (work / "stryker.conf.json").write_text(json.dumps(config))
        run(["node_modules/.bin/stryker", "run", "stryker.conf.json"], cwd=work, stdout=sp.DEVNULL)
        report = json.loads((work / "reports/mutation/mutation.json").read_text())
        mutants = report["files"][recipe["file"]]["mutants"]
        require(any(m["replacement"] == recipe["mutant"] and m["status"] == "Killed" for m in mutants),
                f"missed prior survivor for {case['id']}")
        require(all(m["status"] == "Killed" and m["location"]["start"]["line"] == recipe["line"] for m in mutants),
                f"unqualified mutant for {case['id']}")
        safe_name = case["id"].replace("/", "_")
        (out / f"{safe_name}.spec.cjs").write_text(spec)
        (out / f"{safe_name}.json").write_text(json.dumps(report, indent=2))
        return {"id": case["id"], "file": recipe["file"], "parentPasses": 3, "candidatePasses": 3,
                "status": "qualified", "statuses": dict(Counter(m["status"] for m in mutants)), "reviewOnly": True}


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate offline ExcelJS survivor qualifications; never executes survivor text.")
    parser.add_argument("--exceljs", required=True, type=Path, help="local ExcelJS checkout (no network access)")
    parser.add_argument("--out", required=True, type=Path, help="repo-relative output directory")
    parser.add_argument("--run", type=Path, default=Path("runs/2026-12-19T1623-shift"), help="repo-relative run recording")
    args = parser.parse_args()
    exceljs = args.exceljs.expanduser().resolve()
    run_dir = args.run if args.run.is_absolute() else Path.cwd() / args.run
    out = args.out if args.out.is_absolute() else Path.cwd() / args.out
    require((exceljs / ".git").exists(), f"--exceljs is not a git checkout: {exceljs}")
    require(run_dir.is_dir(), f"run directory not found: {run_dir}")
    out.mkdir(parents=True, exist_ok=True)
    cases = load_recorded_cases(run_dir)
    require(cases, "no pinned survivor cases found")
    results = [qualify_case(case, exceljs, out) for case in cases]
    (out / "results.json").write_text(json.dumps(results, indent=2) + "\n")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
