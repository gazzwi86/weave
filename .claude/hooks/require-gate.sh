#!/bin/bash
# Stop hook: demand gate evidence before the turn ends (.AGENT_HARDENING_SPEC.md §9.4).
# Blocks (exit 2) if tracked files under app/ changed and no fresh gate marker exists.
#
# Spec §9.4 bypasses — structural vs implemented here:
#   - "subagents still running" / "awaiting human input": STRUCTURAL. The Stop hook
#     only fires when the main turn actually ends; a turn paused on subagents or a
#     question has not ended, so no script check is needed.
#   - "no code changed": implemented (empty git porcelain under app/).
#   - "gate ran and failed, turn reports it honestly": implemented (recent marker
#     with nonzero exit passes).
#   - loop guard: stop_hook_active in stdin JSON.
#   - logged escape hatch: SKIP_GATE_STOP=1.

input=$(cat)
root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
marker="$root/.claude/last-gate.json"

# Loop guard: we already blocked once this stop.
case "$input" in
  *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;;
esac

# Logged escape hatch.
if [ "$SKIP_GATE_STOP" = "1" ]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) SKIP_GATE_STOP" >> "$root/.claude/gate-edits.log"
  exit 0
fi

# Nothing changed under app/ → nothing to gate. Refresh first: worktree adds and
# pnpm touch mtimes without changing content, and a stale stat cache reads as dirty.
git -C "$root" update-index --refresh -q >/dev/null 2>&1
changed=$(git -C "$root" status --porcelain -- app 2>/dev/null)
[ -z "$changed" ] && exit 0

block() { echo "run pnpm gate and paste output" >&2; exit 2; }

[ -f "$marker" ] || block

# Marker ts (epoch seconds, written by pnpm gate); fall back to marker mtime.
if command -v jq >/dev/null 2>&1; then
  ts=$(jq -r '.ts // empty' "$marker" 2>/dev/null)
else
  ts=$(grep -o '"ts"[[:space:]]*:[[:space:]]*[0-9]*' "$marker" | grep -o '[0-9]*$')
fi
case "$ts" in ''|*[!0-9]*) ts=$(stat -f %m "$marker" 2>/dev/null || stat -c %Y "$marker") ;; esac

# Newest mtime among changed files under app/.
newest=0
while IFS= read -r line; do
  p=${line:3}
  p=${p##* -> } # renames: take the new path
  f="$root/$p"
  [ -e "$f" ] || continue
  m=$(stat -f %m "$f" 2>/dev/null || stat -c %Y "$f")
  [ "$m" -gt "$newest" ] 2>/dev/null && newest=$m
done <<EOF
$changed
EOF

# Fresh marker: gate ran after the last change.
[ "$ts" -ge "$newest" ] 2>/dev/null && exit 0

# Honest red report: gate ran recently (15 min) and failed — allowed.
if command -v jq >/dev/null 2>&1; then
  gexit=$(jq -r '.exit // 0' "$marker" 2>/dev/null)
else
  gexit=$(grep -o '"exit"[[:space:]]*:[[:space:]]*[0-9]*' "$marker" | grep -o '[0-9]*$')
fi
now=$(date +%s)
if [ "${gexit:-0}" -ne 0 ] 2>/dev/null && [ $((now - ts)) -lt 900 ]; then
  exit 0
fi

block
