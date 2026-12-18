#!/usr/bin/env bash
set -e

SHIFT_ID=""
for arg in "$@"; do
  case "$arg" in
    --shift-id=*)
      SHIFT_ID="${arg#*=}"
      ;;
  esac
done

if [ -z "$SHIFT_ID" ]; then
  for ((i=1; i<=$#; i++)); do
    if [ "${!i}" = "--shift-id" ]; then
      j=$((i+1))
      SHIFT_ID="${!j}"
      break
    fi
  done
fi

if [ -z "$SHIFT_ID" ]; then
  echo "Error: --shift-id is required" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_DIR"

if [ -n "$RUNS_DIR" ]; then
  RUN_DIR="$RUNS_DIR/$SHIFT_ID"
else
  RUN_DIR="runs/$SHIFT_ID"
fi
mkdir -p "$RUN_DIR"

if [ -f "$RUN_DIR/done.json" ]; then
  exit 0
fi

if [ -f "$RUN_DIR/supervisor.pid" ]; then
  PID="$(cat "$RUN_DIR/supervisor.pid" 2>/dev/null || true)"
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    exit 0
  fi
fi

if [ -f "$HOME/.nvm/nvm.sh" ]; then
  source "$HOME/.nvm/nvm.sh"
fi

if [ -n "$TIRION_BUILD_PROVIDER_PROFILE" ]; then
  export TIRION_BUILD_PROVIDER_PROFILE
fi
if [ -n "$TIRION_MODEL" ]; then
  export TIRION_MODEL
fi
if [ -n "$MAX_SHIFT_USD" ]; then
  export MAX_SHIFT_USD
fi

echo "[keep-alive] $(date +'%H:%M:%S') Starting crew for shift $SHIFT_ID"

setsid nohup node bin/night-shift.js "$@" >> "$RUN_DIR/console.log" 2>&1 &
exit 0
