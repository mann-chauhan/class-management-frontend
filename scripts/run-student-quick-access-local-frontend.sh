#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." >/dev/null && pwd -P)"
command -v npm >/dev/null 2>&1 || {
  printf '%s\n' 'Quick Access frontend refused: npm is required.' >&2
  exit 1
}
command -v lsof >/dev/null 2>&1 || {
  printf '%s\n' 'Quick Access frontend refused: lsof is required for the isolated port check.' >&2
  exit 1
}
if lsof -nP -iTCP:4201 -sTCP:LISTEN >/dev/null 2>&1; then
  printf '%s\n' 'Quick Access frontend refused: port 4201 is already occupied.' >&2
  exit 1
fi

cd "$repo_dir"
exec npm start -- --configuration quick-access-local --port 4201
