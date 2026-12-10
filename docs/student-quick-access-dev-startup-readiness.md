# Ordinary DEV startup and Quick Access activation readiness

Reviewed: 2026-12-02. Source-only changes; neither application nor database was
started or accessed. The original database's successful V90 validation, no-op
migration and Hibernate initialization are operator-provided runtime evidence.
They do not follow from the isolated database's migration history and were not
independently rechecked here.

## Confirmed failure and correction

`StudentCredentialExportController` and `StudentCredentialExportService` are
unconditional Spring beans. `AdminReauthenticationRateLimitConfiguration` is
conditional on `student-access.enabled=true`; its limiter coordinator is not an
unconditional `@Service`. The export service incorrectly required the coordinator
as a constructor dependency even with the feature disabled.

The export service now receives `ObjectProvider<AdminReauthenticationRateLimitService>`,
as the existing `StudentLoginAccessOperationService` does. Sensitive export
requires the feature enabled, an active authorized Admin session, a real limiter,
owned selected students, credential provisioning/crypto and successful auditing.
Missing limiter fails with the existing unavailable exception; there is no no-op
limiter. Standard exports never resolve that limiter or decrypt credentials.
Existing audit transactions and output limits remain unchanged.

The existing export options response now includes `secretCodeExportAvailable`.
It requires the feature flag and both limiter/provisioning providers. The dialog
loads availability when opened and disables sensitive selection/download when
unavailable or while loading. Ordinary export remains available.

## Reviewed conditional dependency graph

Backend paths are under `src/main/java/com/classmanagement/class_management_system/`:

- `config/StudentAccessCryptoConfiguration.java`: enabled-only crypto creation;
  validates persistent AES/HMAC configuration, without a permissive fallback.
- `config/StudentQuickAccessRateLimitConfiguration.java`: enabled-only Redis
  transport/scripts/IP resolver; validates configuration, TLS and timeouts.
- `config/AdminReauthenticationRateLimitConfiguration.java`: enabled-only Admin
  limiter identity/script/coordinator/filter; missing dependencies fail Spring
  registration rather than creating an unrestricted service.
- `student/access/service/StudentQuickAccessAuthenticationOrchestrator.java`:
  enabled-only authentication orchestration with mandatory authentication/rate
  services.
- `student/access/service/StudentAccessProvisioningService.java`: enabled-only,
  conditional on crypto; absent provisioning makes sensitive operations unavailable.
- `student/access/service/StudentQuickAccessConversionService.java`: enabled-only
  and conditional on required security components; conversion remains proof-bound.
- `student/access/service/StudentLoginAccessOperationService.java`: always present;
  obtains optional limiter/provisioning/conversion only through fail-closed guards.
- `student/access/service/AdminLoginAccessReauthenticationTransactionService.java`:
  production constructor obtains the optional limiter; disabled and missing-service
  checks protect the operation. Testing constructors do not select production wiring.
- `student/access/service/AdminSessionAuthorizationService.java`: always present;
  mandatory JWT and persisted active-session checks.
- `student/access/service/StudentExportFilterService.java`: JPA filtering/counting;
  no secret decryption and no mandatory Redis dependency.
- `student/access/audit/service/StudentCredentialExportAuditService.java`: always
  present with repository dependencies; sensitive success auditing joins the export
  transaction and must commit before the controller can release a file.
- `config/SecurityConfig.java`: conditional request filters are injected through
  providers; absence does not disable ordinary authentication/authorization.

No other confirmed conditional dependency defect was found in these paths. This
review and focused contexts do not prove a complete production application startup.

## Configuration and safe original DEV restart

`application.yaml` defaults `student-access.enabled` to
`${STUDENT_ACCESS_ENABLED:false}`. The dev/prod profile files do not override that
flag. The isolated local profile uses the same false default; its guarded launcher
supplies explicit local-only configuration. No flag/profile file was changed.

In the existing IntelliJ original application Run Configuration:

1. Keep its existing approved original DEV database/JWT/mail environment. Do not
   copy the isolated local environment or keys into it. Do not print credentials.
2. Use active profile `dev`; set `STUDENT_ACCESS_ENABLED=false`.
3. Use these program arguments for this no-migration restart:

   ```text
   --spring.profiles.active=dev --server.port=8080 --student-access.enabled=false --spring.flyway.enabled=false
   ```

4. Rebuild and run `ClassManagementSystemApplication` from IntelliJ. Do not launch
   the isolated launcher for the original application. Do not kill unrelated listeners.
5. Confirm complete ApplicationContext initialization, Tomcat on 8080 and the
   `Started ClassManagementSystemApplication` line. Then, in the operator terminal:

   ```bash
   curl --silent --show-error --output /dev/null --write-out 'health_http=%{http_code}\n' \
     http://127.0.0.1:8080/api/v1/health
   ```

Expected: HTTP 200. Verify an ordinary student CSV export remains functional and
Secret Code export is unavailable. Do not reveal/regenerate credentials or create
PIN students in this disabled run. These restart steps were not executed by Codex.
Disabling Flyway here is an explicit startup argument; normal migration policy was
not edited. It relies on the supplied original V90 evidence, not on a new query.

## Separate original-environment activation plan (not authorized or executed)

1. Resolve Phase 1C live security/database evidence and obtain explicit acceptance.
2. Independently inventory original historical PASSWORD students and academic/
   financial relationships using an authorized read-only review. PIN-only login
   rejects historical PASSWORD students until explicit per-student conversion.
3. Establish environment-specific Redis TLS/ACL transport, mandatory Lua command
   permissions, trusted proxy CIDRs, timeouts and operation-specific limit evidence.
4. Provision persistent, separate original-environment AES-GCM/HMAC/rate-limit/JWT
   secrets through the approved secret store. Never copy synthetic local keys.
   Back up key versions securely with database backups; losing keys makes existing
   protected material unrecoverable. Test restoration separately.
5. Verify original schema history/contracts independently when authorized; V90
   history alone is not proof of encryption, ACL or runtime security readiness.
6. Select gate capacity only after benchmarking and separate approval if historical
   password-bound conversion requires it. No gate provisioning is part of this fix.
7. Enable Quick Access only through a separately reviewed rollout. Test enabled
   startup, authorized tenant-bound export, no-store, audit-before-release, limits,
   revocation and fail-closed Redis/crypto/audit behavior with synthetic fixtures.
8. Convert historical students individually through the existing Admin-confirmed,
   reauthenticated conversion workflow. Preserve IDs/enrollments/fees/attendance;
   revoke old sessions and deliver new codes through the protected reveal path.
9. On incident, disable the feature to stop sensitive operations; ordinary exports
   remain available. Disabling does not restore historical password login or revert
   converted credentials. Keep required keys and audit data; restore from an approved
   consistent backup only under a separate recovery plan, not by replaying migrations.

Remaining blockers: actual original DEV restart confirmation; complete enabled
application startup confirmation after this revision; Phase 1C acceptance; original
student compatibility inventory; environment-specific security provisioning and
approved rollout/recovery evidence. No activation or Phase 2 approval is implied.

## Validation on this revision

- Isolated backend copy: `/private/tmp/campusedge-dev-wiring-qe_9wi2b`.
- `./mvnw -q -DskipTests -Dmaven.resources.skip=true compile`: PASS.
- Focused export/filter/controller/audit-wiring/operation/context suite: 32 tests,
  zero failures/errors/skips. Four test methods exercise actual Spring registration;
  disabled and mocked-enabled export contexts load the real dev/local/prod YAML
  property sources. The enabled real limiter configuration without dependencies
  is expected to fail context initialization. These are bounded component contexts,
  not complete Boot application startup or proof of live Redis/crypto availability.
- Focused zoneless Student List/export-dialog suite: 38 tests PASS, including
  disabled sensitive selection while ordinary download remains available.
- Angular production build PASS with existing style budget/CommonJS warnings.
- Both worktree diff checks PASS; new source/doc whitespace checks PASS.
- Live startup, health and database state: NOT EXECUTED by Codex in this task.
