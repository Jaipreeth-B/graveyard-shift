#!/usr/bin/env bash
set -euo pipefail

# Safe by default: this command only validates the local launch plan.
START=0
ADAPTIVE=0
SHIFT_ID=""
ARGS=()
for arg in "$@"; do
  case "$arg" in
    --start) START=1 ;;
    --adaptive-scout) ADAPTIVE=1; ARGS+=("--adaptive-scout") ;;
    --shift-id=*) SHIFT_ID="${arg#*=}"; ARGS+=("$arg") ;;
    --shift-id) ARGS+=("$arg") ;;
    --hours=*|--max-fixes=*|--retry-refused|--no-staging-scan|--drill=*) ARGS+=("$arg") ;;
    *) ARGS+=("$arg") ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_DIR"

export TIRION_BUILD_PROVIDER_PROFILE="${TIRION_BUILD_PROVIDER_PROFILE:-openai-codex}"
export TIRION_MODEL="${TIRION_MODEL:-gpt-5.6-luna}"
export TIRION_FALLBACK_PROFILE="${TIRION_FALLBACK_PROFILE:-openai-codex}"
export TIRION_FALLBACK_MODEL="${TIRION_FALLBACK_MODEL:-gpt-5.6-luna}"

if [[ -z "$SHIFT_ID" ]]; then
  SHIFT_ID="$(node -e "import('./src/run/run-dir.js').then(({makeRunId}) => process.stdout.write(makeRunId(new Date(), 'shift')))" )"
fi

printf 'preflight: shift=%s provider=%s model=%s fallback=%s/%s adaptive-scout=%s\n' \
  "$SHIFT_ID" "$TIRION_BUILD_PROVIDER_PROFILE" "$TIRION_MODEL" \
  "$TIRION_FALLBACK_PROFILE" "$TIRION_FALLBACK_MODEL" "$ADAPTIVE"

if (( ! START )); then
  printf 'preflight only; pass --start to launch the night shift\n'
  exit 0
fi

exec "$SCRIPT_DIR/night-shift-once.sh" "${ARGS[@]}"
