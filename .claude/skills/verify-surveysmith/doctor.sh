#!/usr/bin/env bash
set -u
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
status=0

want=$(sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' "$root/package.json")
if ! have=$(bun --version 2>/dev/null); then
  echo "FAIL bun not found, repo pins $want"
  status=1
elif [ "$have" = "$want" ]; then
  echo "ok   bun $have"
else
  echo "warn bun $have, repo pins $want, sizes only valid on the pinned version"
fi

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

listener() {
  if command -v lsof >/dev/null; then
    lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null | head -1
  else
    ss -ltnpH "sport = :$1" 2>/dev/null | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1
  fi
}

if ! command -v lsof >/dev/null && ! command -v ss >/dev/null; then
  echo "FAIL cannot check ports: neither lsof nor ss is installed"
  exit 1
fi

for entry in "${E2E_PORT:-4173}:reuse" "${E2E_REACT_PORT:-4174}:reuse" "${E2E_EXAMPLE_PORT:-8788}:fresh"; do
  port=${entry%:*}
  pid=$(listener "$port")
  if [ -z "$pid" ]; then
    echo "ok   port $port free"
    continue
  fi
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null || lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
  cmd=$(ps -o args= -p "$pid")
  if [ "${entry#*:}" = fresh ]; then
    echo "FAIL port $port held by pid $pid from $cwd; bun run e2e:example needs it free: $cmd"
    status=1
    continue
  fi
  case "$cwd" in
    "$root" | "$root"/*) echo "warn port $port held by pid $pid in this checkout, Playwright will reuse it: $cmd" ;;
    *)
      echo "FAIL port $port held by pid $pid from $cwd: $cmd"
      status=1
      ;;
  esac
done

exit $status
