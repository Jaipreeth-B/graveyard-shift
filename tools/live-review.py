#!/usr/bin/env python3
"""Generate a fixed, review-only test for one held direct survivor.

Only state.json is read. Survivor replacement text is compared as data and is
never interpolated into generated executable code.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from qualify import RECIPES, format_spec


def _changed_lines(fix: dict) -> set[int]:
    ranges = fix.get("changedRanges") or []
    if not ranges and fix.get("changedRange"):
        ranges = [fix["changedRange"]]
    lines: set[int] = set()
    for changed in ranges:
        if isinstance(changed, list) and len(changed) == 2:
            lines.update(range(changed[0], changed[1] + 1))
    return lines


def _not_proven(state: dict) -> bool:
    steps = state.get("steps") or {}
    proof = steps.get("prover_prove") or {}
    if proof.get("proven") is True:
        return False
    land = steps.get("prover_land") or {}
    if str(land.get("outcome", "")).lower() == "proven":
        return False
    verdict = state.get("verdict")
    return str(verdict).lower() not in {"proven", "true"}


def select_recipe(state: dict) -> tuple[dict, dict] | None:
    """Return (recipe, survivor) only for a direct, held, unproven survivor."""
    if not _not_proven(state):
        return None
    steps = state.get("steps") or {}
    fix = steps.get("surgeon_fix") or {}
    mutation = (steps.get("prover_prove") or {}).get("evidence", {}).get("mutation") or {}
    if (mutation.get("changedLine") or {}).get("survived", 0) <= 0:
        return None
    changed_lines = _changed_lines(fix)
    recipes = {(recipe["file"], recipe["line"], recipe["mutant"]): recipe for recipe in RECIPES}
    for survivor in mutation.get("survivors") or []:
        key = (survivor.get("file"), survivor.get("line"), survivor.get("replacement"))
        recipe = recipes.get(key)
        if recipe and survivor.get("file") == fix.get("file") and survivor.get("line") in changed_lines:
            return recipe, survivor
    return None


def generate(fix_dir: Path) -> bool:
    state = json.loads((fix_dir / "state.json").read_text())
    selected = select_recipe(state)
    if selected is None:
        return False
    recipe, survivor = selected
    lab = fix_dir / "lab"
    lab.mkdir(exist_ok=True)
    (lab / "spec.cjs").write_text(format_spec(recipe))
    metadata = {
        "reviewOnly": True,
        "status": "held",
        "file": recipe["file"],
        "line": recipe["line"],
        "replacement": survivor["replacement"],
    }
    (lab / "review.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate a review-only test from one held survivor")
    parser.add_argument("--fix-dir", required=True, type=Path)
    args = parser.parse_args()
    generate(args.fix_dir.expanduser().resolve())


if __name__ == "__main__":
    main()
