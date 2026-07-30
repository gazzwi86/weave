#!/bin/bash
# PreToolUse hook: block known gate bypasses (.AGENT_HARDENING_SPEC.md §9.3).
# Exit 2 blocks the tool call; anything on stderr is shown to the agent.

input=$(cat)

deny() { echo "blocked: $1" >&2; exit 2; }

if command -v jq >/dev/null 2>&1; then
  tool=$(printf '%s' "$input" | jq -r '.tool_name // empty')
  case "$tool" in
    Bash)       field=$(printf '%s' "$input" | jq -r '.tool_input.command // empty') ;;
    Edit|Write) field=$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty') ;;
    *) exit 0 ;;
  esac
else
  # ponytail: no jq — match against the raw JSON; fine for these literal patterns
  tool=$(printf '%s' "$input" | grep -o '"tool_name"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | grep -o '[A-Za-z]*"$' | tr -d '"')
  field=$input
fi

case "$tool" in
  Bash)
    case "$field" in
      *"git commit"*--no-verify*) deny "git commit --no-verify skips the gate hooks" ;;
    esac
    case "$field" in
      *CRAP_MAX=*) deny "CRAP_MAX env override; the threshold lives in app/gate-thresholds.json" ;;
    esac
    if printf '%s' "$field" | grep -q 'audit' && \
       printf '%s' "$field" | grep -Eq -- '--audit-level[ =](low|moderate|info|none)'; then
      deny "--audit-level below high weakens the supply-chain gate"
    fi
    ;;
  Edit|Write)
    case "$field" in
      *app/gate-thresholds.json*|*.claude/settings.json*|*.claude/hooks/*)
        if [ "$ALLOW_GATE_EDIT" = "1" ]; then
          # logged escape hatch (spec §9.4: a hook with no escape hatch gets deleted)
          root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
          echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) ALLOW_GATE_EDIT $field" >> "$root/.claude/gate-edits.log"
          exit 0
        fi
        deny "gate-protected file: $field (set ALLOW_GATE_EDIT=1 for a logged, deliberate edit)"
        ;;
    esac
    ;;
esac

exit 0
