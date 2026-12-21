#!/usr/bin/env bash
set -euo pipefail

START=0
RAW_ARGS=()
for arg in "$@"; do
  if [[ "$arg" == "--start" ]]; then
    START=1
  else
    RAW_ARGS+=("$arg")
  fi
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_DIR"

# Normalize only through the shared parser; --start is a wrapper control, never passed to the crew.
RAW_ARGS+=(--adaptive-scout)
NORMALIZED_OUTPUT="$(node --input-type=module - "${RAW_ARGS[@]}" <<'NODE'
import { parseShiftArgs, shiftArgv } from './src/shift/args.js';
try {
  const parsed = parseShiftArgs(process.argv.slice(2));
  for (const arg of shiftArgv(parsed)) console.log(arg);
} catch (error) {
  console.error(error?.message ?? error);
  process.exit(1);
}
NODE
)"
mapfile -t NORMALIZED_ARGS <<< "$NORMALIZED_OUTPUT"

export TZ="Asia/Kolkata"
export TIRION_BUILD_PROVIDER_PROFILE="${TIRION_BUILD_PROVIDER_PROFILE:-openai-codex}"
export TIRION_MODEL="${TIRION_MODEL:-gpt-5.6-luna}"
export TIRION_FALLBACK_PROFILE="${TIRION_FALLBACK_PROFILE:-openai-codex}"
export TIRION_FALLBACK_MODEL="${TIRION_FALLBACK_MODEL:-gpt-5.6-luna}"
export GS_REVIEW_LAB="${GS_REVIEW_LAB:-1}"

SHIFT_ID="${NORMALIZED_ARGS[1]}"
printf 'preflight: shift=%s provider=%s model=%s fallback=%s/%s adaptive-scout=1 TZ=%s\n' \
  "$SHIFT_ID" "$TIRION_BUILD_PROVIDER_PROFILE" "$TIRION_MODEL" \
  "$TIRION_FALLBACK_PROFILE" "$TIRION_FALLBACK_MODEL" "$TZ"

if (( ! START )); then
  printf 'preflight only; pass --start to launch the night shift\n'
  exit 0
fi

# Start-time safety checks are read-only, and intentionally do not touch any target repository.
node --input-type=module <<'NODE'
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { loadConfig } from './src/config.js';

const config = loadConfig();
const problems = [];
for (const target of config.targets ?? []) {
  const dir = resolve(target.dir.replace(/^~(?=\/|$)/, homedir()));
  if (!existsSync(dir)) {
    problems.push(`${target.name ?? target.key}: target directory missing (${dir})`);
    continue;
  }
  if (!existsSync(join(dir, '.git'))) problems.push(`${target.name ?? target.key}: not a git checkout (${dir})`);
  if (!existsSync(join(dir, 'package.json'))) problems.push(`${target.name ?? target.key}: package.json missing`);
  if (!existsSync(join(dir, 'node_modules'))) problems.push(`${target.name ?? target.key}: node_modules missing`);
  const stryker = resolve(dir, target.strykerConfigPath ?? 'stryker.conf.json');
  if (!existsSync(stryker)) problems.push(`${target.name ?? target.key}: Stryker config missing (${stryker})`);
  if (existsSync(join(dir, '.git'))) {
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir, encoding: 'utf8' }).trim();
    if (dirty) problems.push(`${target.name ?? target.key}: tracked worktree is dirty`);
  }
}
if (problems.length) {
  console.error(`preflight rejected:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  process.exit(1);
}
NODE

exec node bin/night-shift.js "${NORMALIZED_ARGS[@]}"
