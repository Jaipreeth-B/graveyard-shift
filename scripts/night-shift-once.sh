#!/usr/bin/env bash
set -e

SHIFT_ID=""
RESUME=false
for arg in "$@"; do
  case "$arg" in
    --shift-id=*)
      SHIFT_ID="${arg#*=}"
      ;;
    --resume)
      RESUME=true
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
  export RUNS_DIR
  RUN_DIR="$RUNS_DIR/$SHIFT_ID"
else
  RUN_DIR="runs/$SHIFT_ID"
fi
mkdir -p "$RUN_DIR"

if [ -f "$RUN_DIR/done.json" ]; then
  exit 0
fi

if [ -f "$RUN_DIR/stopped.json" ] && [ "$RESUME" = false ]; then
  reason="stopped"
  reason="$(sed -n 's/.*"reason":"\([^"]*\)".*/\1/p' "$RUN_DIR/stopped.json")"
  [ -n "$reason" ] || reason="stopped"
  echo "[keep-alive] Shift $SHIFT_ID is $reason. Nothing started; use --resume to resume."
  exit 0
fi
if [ "$RESUME" = true ]; then
  rm -f "$RUN_DIR/stopped.json"
fi

crew_pid_matches() {
  local pid="$1"
  local expected_script="$2"
  local expected_shift="$3"
  local cmdline arg found_script=false found_shift=false next_is_shift=false
  if ! kill -0 "$pid" 2>/dev/null; then return 1; fi
  if [ ! -r "/proc/$pid/cmdline" ]; then return 0; fi
  if ! cmdline="$(tr '\0' '\n' < "/proc/$pid/cmdline" 2>/dev/null)"; then return 0; fi
  while IFS= read -r arg; do
    if [ "$next_is_shift" = true ]; then
      [ "$arg" = "$expected_shift" ] && found_shift=true
      next_is_shift=false
    elif [ "$arg" = "$expected_script" ] || [[ "$arg" == */$expected_script ]]; then
      found_script=true
    elif [ "$arg" = "--shift-id" ]; then
      next_is_shift=true
    elif [[ "$arg" == --shift-id=* ]]; then
      [ "${arg#*=}" = "$expected_shift" ] && found_shift=true
    fi
  done <<< "$cmdline"
  [ "$found_script" = true ] && [ "$found_shift" = true ]
}

if [ -f "$RUN_DIR/supervisor.pid" ]; then
  PID="$(cat "$RUN_DIR/supervisor.pid" 2>/dev/null || true)"
  if [ -n "$PID" ] && crew_pid_matches "$PID" "bin/night-shift.js" "$SHIFT_ID"; then
    exit 0
  elif [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    echo "[keep-alive] ignoring stale supervisor pid $PID (not this crew)"
  fi
fi

if [ -f "$HOME/.nvm/nvm.sh" ]; then
  source "$HOME/.nvm/nvm.sh"
fi

NIGHT_ENV_FILE="${NIGHT_ENV:-$HOME/.config/night-shift/night.env}"
if [ -f "$NIGHT_ENV_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line_trimmed="${line#"${line%%[![:space:]]*}"}"
    line_trimmed="${line_trimmed%"${line_trimmed##*[![:space:]]}"}"

    if [ -z "$line_trimmed" ] || [[ "$line_trimmed" =~ ^# ]]; then
      continue
    fi

    if [[ "$line_trimmed" == *=* ]]; then
      key="${line_trimmed%%=*}"
      val="${line_trimmed#*=}"

      key="${key#"${key%%[![:space:]]*}"}"
      key="${key%"${key##*[![:space:]]}"}"

      if [[ "$val" =~ ^\"(.*)\"$ ]] || [[ "$val" =~ ^\'(.*)\'$ ]]; then
        val="${BASH_REMATCH[1]}"
      fi

      case "$key" in
        TIRION_BUILD_PROVIDER_PROFILE|TIRION_MODEL|TIRION_FALLBACK_PROFILE|TIRION_FALLBACK_MODEL|TIRION_MAX_REQUESTS|MAX_SHIFT_USD|FALLBACK_BUDGET_USD|MAX_TIRION_CALLS|OPEN_PR|TZ|TARGETS_JSON)
          export "$key=$val"
          ;;
        *)
          echo "[night-shift-once] Warning: Ignored key '$key' in $NIGHT_ENV_FILE" >&2
          ;;
      esac
    else
      echo "[night-shift-once] Warning: Ignored line in $NIGHT_ENV_FILE: $line_trimmed" >&2
    fi
  done < "$NIGHT_ENV_FILE"
fi

if [ -n "$TIRION_BUILD_PROVIDER_PROFILE" ]; then
  export TIRION_BUILD_PROVIDER_PROFILE
fi
if [ -n "$TIRION_MODEL" ]; then
  export TIRION_MODEL
fi
if [ -n "$TIRION_MAX_REQUESTS" ]; then
  export TIRION_MAX_REQUESTS
fi
if [ -n "$MAX_SHIFT_USD" ]; then
  export MAX_SHIFT_USD
fi
if [ -n "$TARGETS_JSON" ]; then
  export TARGETS_JSON
fi

echo "[keep-alive] $(date +'%H:%M:%S') Starting crew for shift $SHIFT_ID"

START_ARGS=()
for arg in "$@"; do
  [ "$arg" = "--resume" ] || START_ARGS+=("$arg")
done
setsid nohup node bin/night-shift.js "${START_ARGS[@]}" </dev/null >> "$RUN_DIR/console.log" 2>&1 &

TIMEOUT="${KEEPALIVE_START_TIMEOUT:-20}"
MAX_LOOPS=$(awk -v t="$TIMEOUT" 'BEGIN { count = int(t / 0.5); if (count < 1) count = 1; print count }')

SUPERVISOR_PID_FILE="$RUN_DIR/supervisor.pid"
for (( i=0; i<MAX_LOOPS; i++ )); do
  if [ -f "$SUPERVISOR_PID_FILE" ]; then
    PID="$(cat "$SUPERVISOR_PID_FILE" 2>/dev/null || true)"
    if [ -n "$PID" ] && crew_pid_matches "$PID" "bin/night-shift.js" "$SHIFT_ID"; then
      echo "[keep-alive] crew started (supervisor pid $PID)"
      exit 0
    fi
  fi
  sleep 0.5
done

if [ -f "$SUPERVISOR_PID_FILE" ]; then
  PID="$(cat "$SUPERVISOR_PID_FILE" 2>/dev/null || true)"
  if [ -n "$PID" ] && crew_pid_matches "$PID" "bin/night-shift.js" "$SHIFT_ID"; then
    echo "[keep-alive] crew started (supervisor pid $PID)"
    exit 0
  fi
fi

echo "[keep-alive] crew did not start within ${TIMEOUT}s; see $RUN_DIR/console.log"
exit 1
