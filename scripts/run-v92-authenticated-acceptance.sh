#!/usr/bin/env bash
set -euo pipefail
umask 077
frontend_repo="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." >/dev/null && pwd -P)"
backend_repo="$(CDPATH= cd -- "$frontend_repo/../class-management-system" >/dev/null && pwd -P)"
backend_scripts="$backend_repo/scripts/student-quick-access-local"
source "$backend_scripts/common.sh"

approval='I_APPROVE_V92_AUTHENTICATED_API_TESTS'
[[ $# -eq 6 && "$1" == --database && "$3" == --fixtures && "$5" == --approve && "$6" == "$approval" ]] ||
  qa_local_die "usage: bash scripts/run-v92-authenticated-acceptance.sh --database cms_qa_restore_app_<unique> --fixtures <mode-600-json> --approve $approval"
target="$2"
fixture_file="$4"
[[ "$target" =~ ^cms_qa_restore_app_[a-z0-9_]{6,24}$ && "$target" != cms_quick_access_local &&
   "$target" != class_management_db && "$target" != cms_leave_test ]] ||
  qa_local_die 'authenticated acceptance target rejected.'
qa_local_require_absolute_external_state
qa_local_reject_unsafe_overrides
state_dir="$(CDPATH= cd -- "$QA_LOCAL_STATE_DIR" && pwd -P)"
[[ -f "$fixture_file" && ! -L "$fixture_file" &&
   "$(CDPATH= cd -- "$(dirname -- "$fixture_file")" && pwd -P)" == "$state_dir" &&
   "$(stat -f '%Lp' "$fixture_file" 2>/dev/null || stat -c '%a' "$fixture_file")" == 600 ]] ||
  qa_local_die 'protected mode-600 acceptance fixture manifest required.'

export V92_EXPECTED_DB="$target"
fixture_values="$(node --input-type=module -e '
import fs from "node:fs";
const f=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
if(f.format!=="campusedge-v92-authenticated-acceptance-fixtures-v1"||f.database!==process.env.V92_EXPECTED_DB)process.exit(2);
const a=f.accounts||{},c=a.credentialAccounts||{};
for(const v of [a.adminAEmail,a.adminBEmail,a.authorizedTeacherEmail,a.restrictedTeacherEmail,c.adminB,c.authorizedTeacher,c.restrictedTeacher])if(typeof v!=="string"||/[\r\n\t]/.test(v))process.exit(3);
process.stdout.write([a.adminAEmail,a.adminBEmail,a.authorizedTeacherEmail,a.restrictedTeacherEmail,c.adminB,c.authorizedTeacher,c.restrictedTeacher].join("\t"));
' "$fixture_file")" || qa_local_die 'acceptance fixture manifest schema or target rejected.'
IFS=$'\t' read -r ADMIN_A_EMAIL ADMIN_B_EMAIL AUTH_TEACHER_EMAIL RESTRICTED_TEACHER_EMAIL ADMIN_B_ACCOUNT AUTH_TEACHER_ACCOUNT RESTRICTED_TEACHER_ACCOUNT <<< "$fixture_values"
[[ -n "$ADMIN_A_EMAIL" && -n "$ADMIN_B_EMAIL" && -n "$AUTH_TEACHER_EMAIL" && -n "$RESTRICTED_TEACHER_EMAIL" ]] || qa_local_die 'fixture account manifest is incomplete.'
qa_local_load_v90_verification_secrets
export QUICK_ACCESS_LOCAL_MIGRATION_DATABASE="$target"
verify="$(qa_local_run_v92 --verify)" || qa_local_die 'target V92, FK or gate verification failed.'
[[ "$verify" == *"LOCAL_V92_VERIFY|PASS|target=$target|terminal=92|gate=C1|permits=0"* ]] || qa_local_die 'target V92, FK or gate verification failed.'

active_record="$QA_LOCAL_STATE_DIR/v92-app-acceptance-$target.active"
[[ -f "$active_record" && ! -L "$active_record" && "$(cat "$active_record")" =~ ^${target}\|[0-9]+$ ]] ||
  qa_local_die 'guarded disposable backend launcher does not identify the target clone.'
active_pid="${active_record##*|}"
kill -0 "$active_pid" 2>/dev/null || qa_local_die 'guarded disposable backend launcher process is not running.'
qa_local_require_command lsof
lsof -nP -iTCP:8081 -sTCP:LISTEN >/dev/null 2>&1 || qa_local_die 'isolated backend port 8081 is not listening.'
lsof -nP -iTCP:4201 -sTCP:LISTEN >/dev/null 2>&1 || qa_local_die 'isolated frontend port 4201 is not listening.'
curl --silent --show-error --fail --max-time 3 http://127.0.0.1:8081/api/v1/health >/dev/null 2>&1 || qa_local_die 'isolated backend health check failed.'
[[ -f "$frontend_repo/src/environments/environment.quick-access-local.ts" ]] || qa_local_die 'quick-access-local frontend configuration is missing.'
rg -q '127\.0\.0\.1:8081/api/v1' "$frontend_repo/src/environments/environment.quick-access-local.ts" || qa_local_die 'isolated frontend API target is not port 8081.'

qa_local_load_application_secrets
qa_local_verify_redis "$STUDENT_ACCESS_REDIS_PASSWORD" >/dev/null
export V92_ACCEPTANCE_API_BASE_URL='http://127.0.0.1:8081/api/v1'
export V92_ACCEPTANCE_FRONTEND_URL='http://localhost:4201'
export V92_ACCEPTANCE_TARGET_DATABASE="$target"
export V92_ACCEPTANCE_FIXTURE_FILE="$fixture_file"
export V92_ADMIN_A_PASSWORD="$QUICK_ACCESS_LOCAL_ADMIN_PASSWORD"
export V92_ADMIN_A_EMAIL="$ADMIN_A_EMAIL" V92_ADMIN_B_EMAIL="$ADMIN_B_EMAIL"
export V92_AUTHORIZED_TEACHER_EMAIL="$AUTH_TEACHER_EMAIL" V92_RESTRICTED_TEACHER_EMAIL="$RESTRICTED_TEACHER_EMAIL"
trap 'qa_local_clear_sensitive_variables; unset V92_ADMIN_A_PASSWORD V92_SUPERADMIN_PASSWORD' EXIT

cd "$frontend_repo"
npm run e2e:v92-authenticated -- --reporter=list
