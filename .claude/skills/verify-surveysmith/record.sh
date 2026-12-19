#!/usr/bin/env bash
set -u
if [ $# -lt 3 ] || [ "$2" != "--" ]; then
  echo "usage: record.sh <feature-id> -- <command...>" >&2
  exit 2
fi
feature=$1
shift 2
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
mkdir -p "$root/.research/verify"
dir=$(mktemp -d "$root/.research/verify/$(date -u +%Y%m%dT%H%M%SZ)-$feature-XXXXXX") || exit 1
log="$dir/run.log"
{
  echo "feature: $feature"
  echo "commit: $(git -C "$root" rev-parse HEAD)$([ -n "$(git -C "$root" status --porcelain)" ] && echo ' (dirty)')"
  echo "command: $*"
  echo "started: $(date -u +%FT%TZ)"
  echo "---"
} >"$log"
start=$SECONDS
(cd "$root" && "$@") 2>&1 | tee -a "$log"
code=${PIPESTATUS[0]}
case "$*" in *playwright* | *e2e*) [ -d "$root/test-results" ] && cp -R "$root/test-results" "$dir/" ;; esac
printf -- '---\nexit: %s\nseconds: %s\n' "$code" "$((SECONDS - start))" | tee -a "$log"
echo "evidence: $dir"
exit "$code"
