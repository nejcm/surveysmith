#!/usr/bin/env bash
set -u
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
status=0

want=$(sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' "$root/package.json")
have=$(bun --version 2>/dev/null || echo missing)
[ "$have" = "$want" ] && echo "ok   bun $have" || echo "warn bun $have, repo pins $want"

echo "info HEAD $(git -C "$root" rev-parse --short HEAD) on $(git -C "$root" branch --show-current)"

for pkg in "$root"/packages/*; do
  name=${pkg##*/}
  newest=$(find "$pkg/dist" -type f -exec ls -t {} + 2>/dev/null | head -1)
  if [ -z "$newest" ]; then
    echo "FAIL $name has no dist; run bun run build"; status=1
  elif [ -n "$(find "$pkg/src" -type f -newer "$newest" -print -quit)" ]; then
    echo "FAIL $name dist is older than src; run bun run build"; status=1
  else
    echo "ok   $name dist is current"
  fi
done

for port in 4173 4174 8788; do
  pid=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | head -1)
  if [ -z "$pid" ]; then
    echo "ok   port $port free"
    continue
  fi
  cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
  cmd=$(ps -o args= -p "$pid")
  case "$cwd" in
    "$root" | "$root"/*) echo "warn port $port held by pid $pid in this checkout: $cmd" ;;
    *) echo "FAIL port $port held by pid $pid from $cwd: $cmd"; status=1 ;;
  esac
done

exit $status
