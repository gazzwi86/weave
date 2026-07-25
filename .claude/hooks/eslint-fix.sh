#!/usr/bin/env bash
# PostToolUse hook: eslint --fix the file just Edit/Write'd, if it's a
# TS/TSX file under app/. Cheap and scoped — no test suite here, that's
# pnpm quality's job at pre-push, not every keystroke.
set -euo pipefail

input="$(cat)"
file_path="$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')"

[ -z "$file_path" ] && exit 0

case "$file_path" in
  *.ts|*.tsx) ;;
  *) exit 0 ;;
esac

repo_root="$(cd "$(dirname "$0")/../.." && pwd)"
app_dir="$repo_root/app"

case "$file_path" in
  "$app_dir"/*) rel_path="${file_path#"$app_dir"/}" ;;
  *) exit 0 ;; # not under app/ — nothing to lint (e.g. app/package.json is excluded above)
esac

( cd "$app_dir" && pnpm exec eslint --fix "$rel_path" ) || true
exit 0
