#!/usr/bin/env bash
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" >/dev/null && pwd -P)"
frontend_dir="$(CDPATH= cd -- "$script_dir/.." >/dev/null && pwd -P)"
cms_dir="$(CDPATH= cd -- "$frontend_dir/.." >/dev/null && pwd -P)"
backend_dir="$cms_dir/class-management-system"
idea_bin="/Applications/IntelliJ IDEA.app/Contents/MacOS/idea"
redis_ca="$HOME/Library/Application Support/CampusEdgePro/student-quick-access-original/redis-ca.crt"
keychain_service="CampusEdgePro.StudentQuickAccessOriginal"
keychain_account="STUDENT_ACCESS_REDIS_PASSWORD"

fail() {
  printf 'CMS_DEV_START|FAIL|reason=%s\n' "$1" >&2
  exit 1
}

[[ "${OSTYPE:-}" == darwin* ]] || fail macOS_required
[[ -d "$backend_dir" ]] || fail backend_project_missing
[[ -x "$idea_bin" ]] || fail IntelliJ_launcher_missing
[[ -r "$redis_ca" ]] || fail Redis_CA_missing_or_unreadable
command -v security >/dev/null 2>&1 || fail macOS_Keychain_unavailable
command -v redis-cli >/dev/null 2>&1 || fail redis_cli_required
command -v lsof >/dev/null 2>&1 || fail lsof_required

if pgrep -f 'com.intellij.idea.Main' >/dev/null 2>&1 \
  || pgrep -f '/IntelliJ IDEA.app/Contents/MacOS/idea' >/dev/null 2>&1; then
  fail quit_IntelliJ_fully_before_launch_so_it_inherits_Keychain_environment
fi

listener="$(lsof -nP -t -iTCP:8080 -sTCP:LISTEN 2>/dev/null || true)"
[[ -z "$listener" ]] || fail port_8080_already_in_use
unset listener

redis_password="$(security find-generic-password \
  -a "$keychain_account" \
  -s "$keychain_service" \
  -w 2>/dev/null)" || fail Redis_Keychain_item_unavailable
[[ -n "$redis_password" ]] || fail Redis_Keychain_item_empty

redis_reply="$(REDISCLI_AUTH="$redis_password" redis-cli \
  --tls \
  --cacert "$redis_ca" \
  --user original_quick_access \
  -h 127.0.0.1 \
  -p 6381 \
  PING 2>/dev/null)" || fail existing_Redis_TLS_or_ACL_check_failed
[[ "$redis_reply" == PONG ]] || fail existing_Redis_TLS_or_ACL_check_failed
unset redis_reply

printf '%s\n' \
  'CMS_DEV_START|PREFLIGHT|PASS|redis=tls_acl|password=keychain|profile=dev|flyway=false' \
  'CMS_DEV_START|NEXT|Start the existing dev Run Configuration; keep Include system environment variables enabled.' \
  'CMS_DEV_START|ANGULAR|Run npm start separately in the frontend project.'

exec env \
  STUDENT_ACCESS_REDIS_PASSWORD="$redis_password" \
  SPRING_PROFILES_ACTIVE=dev \
  SPRING_FLYWAY_ENABLED=false \
  "$idea_bin" "$backend_dir"
