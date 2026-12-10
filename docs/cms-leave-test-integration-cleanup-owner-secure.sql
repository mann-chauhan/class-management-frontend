-- cms_leave_test integration-fixture provenance and cleanup proposal.
-- REVIEW ONLY: do not execute from the application, a migration, a test, or
-- an unreviewed psql session. A DBA must review the target and every grant in
-- a separate change window.
--
-- The fixed datasource guard requires cms_leave_test. A disposable database
-- per run would provide stronger isolation, but cannot be used here without a
-- separately reviewed guard change. This proposal therefore uses database-
-- managed provenance on the approved target. Fixture creation and cleanup
-- must use the same physical PostgreSQL backend session.

BEGIN;

SELECT pg_catalog.pg_advisory_xact_lock(
    0,
    pg_catalog.hashtext('cms_leave_test.integration_fixture_provenance')
);

-- Installation preflight: fail before any object is created. Run this block
-- on the fixed target as the separately approved DBA installer.
DO $preflight$
DECLARE

    v_role_oid oid;
    v_relation regclass;
    v_relkind "char";
    v_relowner oid;
    v_owner_role name;
    v_required_relation text;
    v_required_sequence text;
    v_required_privilege text;
    v_allowed_privileges text[];
    v_sequence regclass;
    v_sequence_owner oid;
BEGIN
    IF current_database() <> 'cms_leave_test'
            OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
            OR inet_server_port() IS DISTINCT FROM 5432
            OR session_user <> current_user
            OR session_user IN ('cms_leave_test', 'cms_leave_test_it')
            OR NOT EXISTS (
                SELECT 1
                FROM pg_catalog.pg_roles
                WHERE rolname = current_user
                  AND rolsuper
                  AND rolcreaterole
            )
            OR NOT pg_catalog.has_database_privilege(
                current_user, current_database(), 'CREATE') THEN
        RAISE EXCEPTION 'FIXTURE_INSTALL_TARGET_OR_INSTALLER_PRIVILEGES_NOT_APPROVED';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles
               WHERE rolname = 'cms_leave_test_cleanup_owner') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_roles
            WHERE rolname = 'cms_leave_test_cleanup_owner'
              AND NOT rolcanlogin
              AND NOT rolinherit
              AND NOT rolsuper
              AND NOT rolcreatedb
              AND NOT rolcreaterole
              AND NOT rolreplication
              AND NOT rolbypassrls
        ) THEN
            RAISE EXCEPTION 'FIXTURE_CLEANUP_OWNER_ATTRIBUTES_INVALID';
        END IF;
        RAISE EXCEPTION 'FIXTURE_CLEANUP_OWNER_ALREADY_EXISTS';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles
               WHERE rolname = 'cms_leave_test_cleanup_recovery') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_roles
            WHERE rolname = 'cms_leave_test_cleanup_recovery'
              AND NOT rolcanlogin
              AND NOT rolinherit
              AND NOT rolsuper
              AND NOT rolcreatedb
              AND NOT rolcreaterole
              AND NOT rolreplication
              AND NOT rolbypassrls
        ) THEN
            RAISE EXCEPTION 'FIXTURE_RECOVERY_ROLE_ATTRIBUTES_INVALID';
        END IF;
        RAISE EXCEPTION 'FIXTURE_RECOVERY_ROLE_ALREADY_EXISTS';
    END IF;

    SELECT oid INTO v_role_oid
    FROM pg_catalog.pg_roles
    WHERE rolname = 'cms_leave_test_it'
      AND rolcanlogin
      AND NOT rolinherit
      AND NOT rolsuper
      AND NOT rolcreatedb
      AND NOT rolcreaterole
      AND NOT rolreplication
      AND NOT rolbypassrls;
    IF v_role_oid IS NULL THEN
        RAISE EXCEPTION 'FIXTURE_INTEGRATION_ROLE_ATTRIBUTES_INVALID';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members
               WHERE member = v_role_oid OR roleid = v_role_oid) THEN
        RAISE EXCEPTION 'FIXTURE_INTEGRATION_ROLE_MEMBERSHIP_INVALID';
    END IF;

    IF pg_catalog.to_regnamespace('public') IS NULL
            OR NOT pg_catalog.has_schema_privilege(current_user, 'public', 'USAGE') THEN
        RAISE EXCEPTION 'FIXTURE_PUBLIC_SCHEMA_PREREQUISITE_INVALID';
    END IF;

    -- Validate ACL provenance, rather than relying only on effective
    -- privileges.  PUBLIC or grant-option entries on the protected target
    -- objects are never silently accepted by this installation artifact.
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_database d
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(d.datacl,
                     pg_catalog.acldefault('d'::"char", d.datdba))) x
        WHERE d.datname = current_database()
          AND (x.grantee = 0 AND x.privilege_type IN ('CREATE', 'CONNECT', 'TEMPORARY'))
    ) OR EXISTS (
        SELECT 1
        FROM pg_catalog.pg_database d
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(d.datacl,
                     pg_catalog.acldefault('d'::"char", d.datdba))) x
        WHERE d.datname = current_database()
          AND x.grantee = v_role_oid
          AND (x.is_grantable OR x.privilege_type <> 'CONNECT')
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_database d
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(d.datacl,
                     pg_catalog.acldefault('d'::"char", d.datdba))) x
        WHERE d.datname = current_database()
          AND x.grantee = v_role_oid
          AND x.privilege_type = 'CONNECT'
          AND NOT x.is_grantable
    ) THEN
        RAISE EXCEPTION 'FIXTURE_DATABASE_ACL_PROVENANCE_INVALID';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_namespace n
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(n.nspacl,
                     pg_catalog.acldefault('n'::"char", n.nspowner))) x
        WHERE n.nspname = 'public'
          AND x.grantee = 0
          AND x.privilege_type IN ('USAGE', 'CREATE')
    ) OR EXISTS (
        SELECT 1
        FROM pg_catalog.pg_namespace n
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(n.nspacl,
                     pg_catalog.acldefault('n'::"char", n.nspowner))) x
        WHERE n.nspname = 'public'
          AND x.grantee = v_role_oid
          AND (x.is_grantable OR x.privilege_type <> 'USAGE')
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_namespace n
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(n.nspacl,
                     pg_catalog.acldefault('n'::"char", n.nspowner))) x
        WHERE n.nspname = 'public'
          AND x.grantee = v_role_oid
          AND x.privilege_type = 'USAGE'
          AND NOT x.is_grantable
    ) THEN
        RAISE EXCEPTION 'FIXTURE_SCHEMA_ACL_PROVENANCE_INVALID';
    END IF;

    -- Inspect ACL provenance for every public table-like relation. PUBLIC
    -- grants and grant options are forbidden globally. The integration role
    -- may have direct grants only on the nine explicitly approved relations;
    -- the exact privileges on each are verified in the checks below.
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(c.relacl,
                     pg_catalog.acldefault('r'::"char", c.relowner))) x
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND (
              x.grantee = 0
              OR x.is_grantable
              OR (
                  x.grantee = v_role_oid
                  AND c.relname NOT IN (
                      'users',
                      'admins',
                      'students',
                      'student_access_credentials',
                      'auth_sessions',
                      'admin_reauthentication_proof_consumptions',
                      'student_access_credential_audit_events',
                      'admin_password_verification_gates',
                      'admin_password_verification_permits'
                  )
              )
          )
    ) THEN
        RAISE EXCEPTION 'FIXTURE_PUBLIC_RELATION_ACL_PROVENANCE_INVALID';
    END IF;

    -- Column ACLs are independent of relation ACLs. NULL attacl means that no
    -- explicit column ACL exists. Any PUBLIC/integration grant or grant option
    -- is outside the approved SELECT/INSERT/UPDATE/REFERENCES policy.
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) x
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND (x.grantee = 0 OR x.grantee = v_role_oid OR x.is_grantable)
    ) THEN
        RAISE EXCEPTION 'FIXTURE_PUBLIC_COLUMN_ACL_PROVENANCE_INVALID';
    END IF;

    FOREACH v_required_relation IN ARRAY ARRAY[
        'users', 'admins', 'students', 'student_access_credentials',
        'auth_sessions', 'admin_reauthentication_proof_consumptions',
        'student_access_credential_audit_events'
    ] LOOP
        v_relation := pg_catalog.to_regclass('public.' || v_required_relation);
        SELECT c.relkind, c.relowner INTO v_relkind, v_relowner
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = v_required_relation;
        IF v_relation IS NULL
                OR v_relkind NOT IN ('r', 'p', 'v', 'm', 'f')
                OR v_relowner IS NULL THEN
            RAISE EXCEPTION 'FIXTURE_TARGET_RELATION_PREREQUISITE_INVALID: %',
                v_required_relation;
        END IF;
        SELECT rolname INTO v_owner_role
        FROM pg_catalog.pg_roles
        WHERE oid = v_relowner;
        IF v_owner_role IS NULL THEN
            RAISE EXCEPTION 'FIXTURE_TARGET_RELATION_OWNER_UNRESOLVED: %',
                v_required_relation;
        END IF;
        IF v_relowner = v_role_oid
                OR NOT pg_catalog.has_table_privilege(
                    current_user, v_relation, 'TRIGGER') THEN
            RAISE EXCEPTION 'FIXTURE_TARGET_TRIGGER_PRIVILEGE_INVALID: %',
                v_required_relation;
        END IF;

        v_allowed_privileges := CASE v_required_relation
            WHEN 'users' THEN ARRAY['SELECT', 'INSERT', 'UPDATE']
            WHEN 'admins' THEN ARRAY['SELECT', 'INSERT']
            WHEN 'students' THEN ARRAY['SELECT', 'INSERT', 'UPDATE']
            WHEN 'student_access_credentials' THEN ARRAY['SELECT', 'INSERT', 'UPDATE']
            WHEN 'auth_sessions' THEN ARRAY['SELECT', 'INSERT', 'UPDATE']
            WHEN 'admin_reauthentication_proof_consumptions' THEN ARRAY['SELECT', 'INSERT']
            WHEN 'student_access_credential_audit_events' THEN ARRAY['SELECT', 'INSERT']
        END;
        IF EXISTS (
            SELECT 1
            FROM pg_catalog.pg_class c
            CROSS JOIN LATERAL pg_catalog.aclexplode(
                COALESCE(c.relacl,
                    pg_catalog.acldefault('r'::"char", c.relowner))) x
            WHERE c.oid = v_relation
              AND x.grantee = 0
        ) OR EXISTS (
            SELECT 1
            FROM pg_catalog.pg_class c
            CROSS JOIN LATERAL pg_catalog.aclexplode(
                COALESCE(c.relacl,
                    pg_catalog.acldefault('r'::"char", c.relowner))) x
            WHERE c.oid = v_relation
              AND x.grantee = v_role_oid
              AND (x.is_grantable OR NOT (x.privilege_type = ANY(v_allowed_privileges)))
        ) THEN
            RAISE EXCEPTION 'FIXTURE_TARGET_RELATION_ACL_PROVENANCE_INVALID: %',
                v_required_relation;
        END IF;
        FOREACH v_required_privilege IN ARRAY v_allowed_privileges LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM pg_catalog.pg_class c
                CROSS JOIN LATERAL pg_catalog.aclexplode(
                    COALESCE(c.relacl,
                        pg_catalog.acldefault('r'::"char", c.relowner))) x
                WHERE c.oid = v_relation
                  AND x.grantee = v_role_oid
                  AND x.privilege_type = v_required_privilege
                  AND NOT x.is_grantable
            ) THEN
                RAISE EXCEPTION 'FIXTURE_TARGET_RELATION_DIRECT_GRANT_MISSING: % %',
                    v_required_relation, v_required_privilege;
            END IF;
        END LOOP;
    END LOOP;

    FOREACH v_required_sequence IN ARRAY ARRAY[
        'users_id_seq', 'admins_id_seq', 'students_id_seq',
        'student_access_credentials_id_seq',
        'student_access_credential_audit_events_id_seq',
        'auth_sessions_id_seq'
    ] LOOP
        v_sequence := pg_catalog.to_regclass('public.' || v_required_sequence);
        SELECT c.relowner INTO v_sequence_owner
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = v_required_sequence
          AND c.relkind = 'S';
        IF v_sequence IS NULL OR v_sequence_owner IS NULL THEN
            RAISE EXCEPTION 'FIXTURE_TARGET_SEQUENCE_PREREQUISITE_INVALID: %',
                v_required_sequence;
        END IF;
        IF v_sequence_owner = v_role_oid
                OR NOT EXISTS (
                    SELECT 1
                    FROM pg_catalog.pg_roles
                    WHERE oid = v_sequence_owner
                ) THEN
            RAISE EXCEPTION 'FIXTURE_TARGET_SEQUENCE_OWNER_INVALID: %',
                v_required_sequence;
        END IF;
        IF EXISTS (
            SELECT 1
            FROM pg_catalog.pg_class c
            CROSS JOIN LATERAL pg_catalog.aclexplode(
                COALESCE(c.relacl,
                    pg_catalog.acldefault('s'::"char", c.relowner))) x
            WHERE c.oid = v_sequence AND x.grantee = 0
        ) OR EXISTS (
            SELECT 1
            FROM pg_catalog.pg_class c
            CROSS JOIN LATERAL pg_catalog.aclexplode(
                COALESCE(c.relacl,
                    pg_catalog.acldefault('s'::"char", c.relowner))) x
            WHERE c.oid = v_sequence
              AND x.grantee = v_role_oid
              AND (x.is_grantable OR x.privilege_type <> 'USAGE')
        ) OR NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_class c
            CROSS JOIN LATERAL pg_catalog.aclexplode(
                COALESCE(c.relacl,
                    pg_catalog.acldefault('s'::"char", c.relowner))) x
            WHERE c.oid = v_sequence
              AND x.grantee = v_role_oid
              AND x.privilege_type = 'USAGE'
              AND NOT x.is_grantable
        ) THEN
            RAISE EXCEPTION 'FIXTURE_TARGET_SEQUENCE_ACL_PROVENANCE_INVALID: %',
                v_required_sequence;
        END IF;
    END LOOP;

    -- The cleanup artifact does not mutate either V87 table, but the
    -- integration-role policy must still be provenance-checked here so the
    -- installation cannot proceed with a gate mutation path or an unexpected
    -- permit grant.  The gate itself must remain unprovisioned.
    IF EXISTS (SELECT 1 FROM public.admin_password_verification_gates) THEN
        RAISE EXCEPTION 'FIXTURE_GATE_CAPACITY_ROW_PRESENT';
    END IF;
    FOREACH v_required_relation IN ARRAY ARRAY[
        'admin_password_verification_gates',
        'admin_password_verification_permits'
    ] LOOP
        v_relation := pg_catalog.to_regclass('public.' || v_required_relation);
        SELECT c.relowner INTO v_relowner
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = v_required_relation
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f');
        IF v_relation IS NULL OR v_relowner IS NULL THEN
            RAISE EXCEPTION 'FIXTURE_V87_RELATION_PREREQUISITE_INVALID: %',
                v_required_relation;
        END IF;
        v_allowed_privileges := CASE v_required_relation
            WHEN 'admin_password_verification_gates' THEN ARRAY['SELECT']
            WHEN 'admin_password_verification_permits' THEN
                ARRAY['SELECT']
        END;
        IF v_relowner = v_role_oid
                OR EXISTS (
                    SELECT 1
                    FROM pg_catalog.pg_class c
                    CROSS JOIN LATERAL pg_catalog.aclexplode(
                        COALESCE(c.relacl,
                            pg_catalog.acldefault('r'::"char", c.relowner))) x
                    WHERE c.oid = v_relation AND x.grantee = 0
                ) OR EXISTS (
                    SELECT 1
                    FROM pg_catalog.pg_class c
                    CROSS JOIN LATERAL pg_catalog.aclexplode(
                        COALESCE(c.relacl,
                            pg_catalog.acldefault('r'::"char", c.relowner))) x
                    WHERE c.oid = v_relation
                      AND x.grantee = v_role_oid
                      AND (x.is_grantable
                           OR NOT (x.privilege_type = ANY(v_allowed_privileges)))
                ) THEN
            RAISE EXCEPTION 'FIXTURE_V87_RELATION_ACL_PROVENANCE_INVALID: %',
                v_required_relation;
        END IF;
        FOREACH v_required_privilege IN ARRAY v_allowed_privileges LOOP
            IF NOT EXISTS (
                SELECT 1
                FROM pg_catalog.pg_class c
                CROSS JOIN LATERAL pg_catalog.aclexplode(
                    COALESCE(c.relacl,
                        pg_catalog.acldefault('r'::"char", c.relowner))) x
                WHERE c.oid = v_relation
                  AND x.grantee = v_role_oid
                  AND x.privilege_type = v_required_privilege
                  AND NOT x.is_grantable
            ) THEN
                RAISE EXCEPTION 'FIXTURE_V87_RELATION_DIRECT_GRANT_MISSING: % %',
                    v_required_relation, v_required_privilege;
            END IF;
        END LOOP;
    END LOOP;

    -- Use each type's governing ACL, including arrays of multiranges.
    IF EXISTS (
        WITH objects AS (
        SELECT 'ROUTINE' AS kind, p.oid::regprocedure::text AS identity,
               p.proowner AS owner_oid, p.proowner AS acl_owner, p.proacl AS acl,
               'f'::"char" AS acl_type
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
        UNION ALL
        SELECT 'TYPE', t.oid::regtype::text, t.typowner, base.typowner,
               base.typacl, 'T'::"char"
        FROM pg_catalog.pg_type t
        JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
        LEFT JOIN pg_catalog.pg_type elem ON elem.typarray = t.oid
        LEFT JOIN pg_catalog.pg_range rng ON rng.rngmultitypid = COALESCE(elem.oid, t.oid)
        JOIN pg_catalog.pg_type base ON base.oid = COALESCE(rng.rngtypid, elem.oid, t.oid)
        WHERE n.nspname = 'public' AND t.typisdefined
        )
        SELECT 1
        FROM objects o
        LEFT JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(o.acl, pg_catalog.acldefault(o.acl_type, o.acl_owner))
        ) x ON true
        WHERE o.owner_oid = v_role_oid OR o.acl_owner = v_role_oid
           OR x.grantee IN (0, v_role_oid)
    ) THEN
        RAISE EXCEPTION 'FIXTURE_ROUTINE_OR_TYPE_ACL_INVALID';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_language
                   WHERE lanname = 'plpgsql')
            OR pg_catalog.to_regprocedure('pg_catalog.gen_random_uuid()') IS NULL THEN
        RAISE EXCEPTION 'FIXTURE_REQUIRED_POSTGRES_CAPABILITY_MISSING';
    END IF;

    IF pg_catalog.to_regnamespace('cms_leave_test_cleanup') IS NOT NULL
            OR pg_catalog.to_regclass('cms_leave_test_cleanup.fixture_manifest') IS NOT NULL
            OR pg_catalog.to_regclass('cms_leave_test_cleanup.fixture_owned_rows') IS NOT NULL
            OR pg_catalog.to_regclass('cms_leave_test_cleanup.fixture_owned_references') IS NOT NULL THEN
        RAISE EXCEPTION 'FIXTURE_CLEANUP_SCHEMA_OR_RELATION_ALREADY_EXISTS';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_type t
        JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'cms_leave_test_cleanup'
          AND t.typname IN ('fixture_manifest', 'fixture_owned_rows',
                            'fixture_owned_references')
    ) THEN
        RAISE EXCEPTION 'FIXTURE_CLEANUP_TYPE_COLLISION';
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger
        WHERE NOT tgisinternal
          AND tgname IN ('trg_fixture_users_provenance',
                         'trg_fixture_admins_provenance',
                         'trg_fixture_students_provenance',
                         'trg_fixture_credentials_provenance',
                         'trg_fixture_sessions_provenance',
                         'trg_fixture_proof_provenance',
                         'trg_fixture_audit_provenance')
    ) THEN
        RAISE EXCEPTION 'FIXTURE_PROVENANCE_TRIGGER_COLLISION';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'cms_leave_test_cleanup'
          AND p.proname IN ('begin_fixture', 'seal_fixture', 'cleanup_fixture',
                            'active_fixture_run', 'record_fixture_row',
                            'record_fixture_reference', 'capture_users_fixture',
                            'capture_admins_fixture', 'capture_students_fixture',
                            'capture_credentials_fixture', 'capture_sessions_fixture',
                            'capture_proof_fixture', 'capture_audit_fixture',
                            'current_backend_start', 'renew_fixture',
                            'recorded_backend_active',
                            'delete_manifest_records', 'recover_expired_fixture')
    ) THEN
        RAISE EXCEPTION 'FIXTURE_CLEANUP_FUNCTION_COLLISION';
    END IF;

    SELECT oid INTO v_role_oid
    FROM pg_catalog.pg_roles
    WHERE rolname = current_user;
    IF v_role_oid IS NULL THEN
        RAISE EXCEPTION 'FIXTURE_INSTALLER_ROLE_UNRESOLVED';
    END IF;
END
$preflight$;

CREATE ROLE cms_leave_test_cleanup_owner
    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS;

CREATE ROLE cms_leave_test_cleanup_recovery
    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS;

CREATE SCHEMA cms_leave_test_cleanup
    AUTHORIZATION cms_leave_test_cleanup_owner;
REVOKE ALL ON SCHEMA cms_leave_test_cleanup FROM PUBLIC;
GRANT USAGE ON SCHEMA cms_leave_test_cleanup TO cms_leave_test_it;
GRANT USAGE ON SCHEMA cms_leave_test_cleanup TO cms_leave_test_cleanup_recovery;

CREATE TABLE cms_leave_test_cleanup.fixture_manifest (
    run_id          uuid PRIMARY KEY,
    backend_pid     integer NOT NULL,
    backend_start   timestamptz NOT NULL,
    login_role      name NOT NULL,
    database_name   name NOT NULL,
    state           varchar(16) NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    lease_expires_at timestamptz NOT NULL,
    sealed_at       timestamptz,
    cleaned_at      timestamptz,
    recovered_at    timestamptz,
    recovered_by    name,
    recovery_outcome varchar(16),
    CONSTRAINT ck_fixture_manifest_state
        CHECK (state IN ('OPEN', 'SEALED', 'CLEANED', 'RECOVERED')),
    CONSTRAINT ck_fixture_manifest_state_times
        CHECK ((state = 'OPEN' AND sealed_at IS NULL AND cleaned_at IS NULL)
            OR (state = 'SEALED' AND sealed_at IS NOT NULL AND cleaned_at IS NULL)
            OR (state = 'CLEANED' AND sealed_at IS NOT NULL AND cleaned_at IS NOT NULL)
            OR (state = 'RECOVERED' AND cleaned_at IS NULL
                AND recovered_at IS NOT NULL AND recovered_by IS NOT NULL
                AND recovery_outcome = 'SUCCESS')),
    CONSTRAINT ck_fixture_manifest_lease
        CHECK (lease_expires_at > created_at)
);

CREATE UNIQUE INDEX ux_fixture_manifest_active_backend
    ON cms_leave_test_cleanup.fixture_manifest
        (backend_pid, backend_start, database_name)
    WHERE state IN ('OPEN', 'SEALED');

CREATE TABLE cms_leave_test_cleanup.fixture_owned_rows (
    run_id      uuid NOT NULL
        REFERENCES cms_leave_test_cleanup.fixture_manifest(run_id)
        ON DELETE RESTRICT,
    object_kind varchar(40) NOT NULL,
    row_id      bigint NOT NULL,
    CONSTRAINT pk_fixture_owned_rows PRIMARY KEY (object_kind, row_id),
    CONSTRAINT ck_fixture_owned_rows_kind
        CHECK (object_kind IN ('USERS', 'ADMINS', 'STUDENTS',
                               'STUDENT_ACCESS_CREDENTIALS',
                               'AUTH_SESSIONS', 'AUDIT_EVENTS')),
    CONSTRAINT ck_fixture_owned_rows_id CHECK (row_id > 0)
);

CREATE TABLE cms_leave_test_cleanup.fixture_owned_references (
    run_id          uuid NOT NULL
        REFERENCES cms_leave_test_cleanup.fixture_manifest(run_id)
        ON DELETE RESTRICT,
    reference_kind  varchar(32) NOT NULL,
    reference_value varchar(100) NOT NULL,
    CONSTRAINT pk_fixture_owned_references
        PRIMARY KEY (reference_kind, reference_value),
    CONSTRAINT ck_fixture_owned_references_kind
        CHECK (reference_kind IN ('SESSION_TOKEN_ID', 'PROOF_JTI',
                                  'AUDIT_CORRELATION_ID')),
    CONSTRAINT ck_fixture_owned_references_value
        CHECK (length(reference_value) > 0)
);

ALTER TABLE cms_leave_test_cleanup.fixture_manifest
    OWNER TO cms_leave_test_cleanup_owner;
ALTER TABLE cms_leave_test_cleanup.fixture_owned_rows
    OWNER TO cms_leave_test_cleanup_owner;
ALTER TABLE cms_leave_test_cleanup.fixture_owned_references
    OWNER TO cms_leave_test_cleanup_owner;

GRANT USAGE ON SCHEMA public TO cms_leave_test_cleanup_owner;
GRANT SELECT ON public.users, public.admins, public.students,
    public.student_access_credentials, public.auth_sessions,
    public.admin_reauthentication_proof_consumptions,
    public.student_access_credential_audit_events
    TO cms_leave_test_cleanup_owner;
GRANT DELETE ON public.student_access_credentials, public.auth_sessions,
    public.admin_reauthentication_proof_consumptions,
    public.student_access_credential_audit_events
    TO cms_leave_test_cleanup_owner;

CREATE FUNCTION cms_leave_test_cleanup.current_backend_start()
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
    v_backend_start timestamptz;
    v_database_name name;
    v_login_role name;
BEGIN
    IF session_user <> 'cms_leave_test_it'
            OR pg_catalog.current_database() <> 'cms_leave_test' THEN
        RAISE EXCEPTION 'FIXTURE_BACKEND_IDENTITY_UNAVAILABLE';
    END IF;
    SELECT a.backend_start INTO v_backend_start
    FROM pg_catalog.pg_stat_activity a
    WHERE a.pid = pg_catalog.pg_backend_pid()
      AND a.datname = pg_catalog.current_database()
      AND a.usename = session_user;
    SELECT pg_catalog.current_database(), session_user
    INTO v_database_name, v_login_role;
    IF v_backend_start IS NULL
            OR v_database_name IS NULL
            OR v_login_role IS NULL
            OR v_database_name <> 'cms_leave_test'
            OR v_login_role <> 'cms_leave_test_it' THEN
        RAISE EXCEPTION 'FIXTURE_BACKEND_IDENTITY_UNAVAILABLE';
    END IF;
    RETURN v_backend_start;
END;
$function$;

-- PostgreSQL hides backend_start for sessions that are not visible to the
-- executing role.  This helper is intentionally owned by the installing
-- superuser, returns no pg_stat_activity row or other backend detail, and is
-- executable only by the cleanup-owner functions below.  It accepts a run ID,
-- not caller-supplied backend identity, and reads the server-recorded binding.
CREATE FUNCTION cms_leave_test_cleanup.recorded_backend_active(p_run_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE
    v_backend_pid integer;
    v_backend_start timestamptz;
    v_login_role name;
    v_database_name name;
    v_observed_backend_start timestamptz;
    v_observed_login_role name;
    v_observed_database_name name;
BEGIN
    IF p_run_id IS NULL
            OR pg_catalog.current_database() <> 'cms_leave_test'
            OR session_user = 'cms_leave_test_it'
            OR NOT pg_catalog.has_function_privilege(
                session_user,
                'cms_leave_test_cleanup.recover_expired_fixture(uuid)',
                'EXECUTE') THEN
        RAISE EXCEPTION 'FIXTURE_BACKEND_IDENTITY_UNAVAILABLE';
    END IF;

    SELECT backend_pid, backend_start, login_role, database_name
    INTO v_backend_pid, v_backend_start, v_login_role, v_database_name
    FROM cms_leave_test_cleanup.fixture_manifest
    WHERE run_id = p_run_id;
    IF NOT FOUND
            OR v_backend_pid IS NULL
            OR v_backend_pid <= 0
            OR v_backend_start IS NULL
            OR v_login_role IS NULL
            OR v_database_name IS NULL
            OR v_login_role <> 'cms_leave_test_it'
            OR v_database_name <> pg_catalog.current_database() THEN
        RAISE EXCEPTION 'FIXTURE_BACKEND_IDENTITY_UNAVAILABLE';
    END IF;

    SELECT a.backend_start, a.usename, a.datname
    INTO v_observed_backend_start, v_observed_login_role,
         v_observed_database_name
    FROM pg_catalog.pg_stat_activity a
    WHERE a.pid = v_backend_pid;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    IF v_observed_backend_start IS NULL
            OR v_observed_login_role IS NULL
            OR v_observed_database_name IS NULL THEN
        RAISE EXCEPTION 'FIXTURE_BACKEND_IDENTITY_UNAVAILABLE';
    END IF;

    RETURN v_observed_backend_start = v_backend_start
        AND v_observed_login_role = v_login_role
        AND v_observed_database_name = v_database_name;
END;
$function$;

CREATE FUNCTION cms_leave_test_cleanup.active_fixture_run()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE
    v_run_id uuid;
    v_backend_start timestamptz;
    v_lease_expires_at timestamptz;
BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RAISE EXCEPTION 'FIXTURE_SESSION_ROLE_NOT_APPROVED';
    END IF;
    v_backend_start := cms_leave_test_cleanup.current_backend_start();
    SELECT run_id, lease_expires_at
    INTO v_run_id, v_lease_expires_at
    FROM cms_leave_test_cleanup.fixture_manifest
    WHERE backend_pid = pg_catalog.pg_backend_pid()
      AND backend_start = v_backend_start
      AND login_role = session_user
      AND database_name = current_database()
      AND state = 'OPEN'
    FOR UPDATE;
    IF v_run_id IS NULL THEN
        RAISE EXCEPTION 'FIXTURE_CONTEXT_REQUIRED';
    END IF;
    IF v_lease_expires_at <= pg_catalog.clock_timestamp() THEN
        RAISE EXCEPTION 'FIXTURE_LEASE_EXPIRED';
    END IF;
    RETURN v_run_id;
END;
$function$;

CREATE FUNCTION cms_leave_test_cleanup.record_fixture_row(
    p_object_kind varchar(40), p_row_id bigint
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE v_run_id uuid;
BEGIN
    v_run_id := cms_leave_test_cleanup.active_fixture_run();
    IF p_row_id IS NULL OR p_row_id <= 0 THEN
        RAISE EXCEPTION 'FIXTURE_ROW_IDENTIFIER_INVALID';
    END IF;
    INSERT INTO cms_leave_test_cleanup.fixture_owned_rows
        (run_id, object_kind, row_id)
    VALUES (v_run_id, p_object_kind, p_row_id);
END;
$function$;

CREATE FUNCTION cms_leave_test_cleanup.record_fixture_reference(
    p_reference_kind varchar(32), p_reference_value varchar(100)
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE v_run_id uuid;
BEGIN
    v_run_id := cms_leave_test_cleanup.active_fixture_run();
    IF p_reference_value IS NULL OR length(p_reference_value) = 0 THEN
        RAISE EXCEPTION 'FIXTURE_REFERENCE_INVALID';
    END IF;
    IF p_reference_kind IN ('PROOF_JTI', 'AUDIT_CORRELATION_ID')
       AND p_reference_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'FIXTURE_UUID_REFERENCE_INVALID';
    END IF;
    INSERT INTO cms_leave_test_cleanup.fixture_owned_references AS existing
        (run_id, reference_kind, reference_value)
    VALUES (v_run_id, p_reference_kind, p_reference_value)
    ON CONFLICT (reference_kind, reference_value) DO UPDATE
        SET run_id = existing.run_id
        WHERE existing.run_id = EXCLUDED.run_id
          AND EXCLUDED.reference_kind = 'SESSION_TOKEN_ID';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FIXTURE_REFERENCE_CONFLICT';
    END IF;
END;
$function$;

CREATE FUNCTION cms_leave_test_cleanup.capture_users_fixture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$ BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RETURN NEW;
    END IF;
    PERFORM cms_leave_test_cleanup.record_fixture_row('USERS', NEW.id);
    RETURN NEW;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.capture_admins_fixture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$ BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RETURN NEW;
    END IF;
    PERFORM cms_leave_test_cleanup.record_fixture_row('ADMINS', NEW.id);
    RETURN NEW;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.capture_students_fixture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$ BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RETURN NEW;
    END IF;
    PERFORM cms_leave_test_cleanup.record_fixture_row('STUDENTS', NEW.id);
    RETURN NEW;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.capture_credentials_fixture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$ BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RETURN NEW;
    END IF;
    PERFORM cms_leave_test_cleanup.record_fixture_row(
        'STUDENT_ACCESS_CREDENTIALS', NEW.id);
    RETURN NEW;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.capture_sessions_fixture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$ BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RETURN NEW;
    END IF;
    PERFORM cms_leave_test_cleanup.record_fixture_row('AUTH_SESSIONS', NEW.id);
    PERFORM cms_leave_test_cleanup.record_fixture_reference(
        'SESSION_TOKEN_ID', NEW.session_token_id);
    RETURN NEW;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.capture_proof_fixture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$ BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RETURN NEW;
    END IF;
    PERFORM cms_leave_test_cleanup.record_fixture_reference(
        'PROOF_JTI', NEW.proof_jti);
    PERFORM cms_leave_test_cleanup.record_fixture_reference(
        'SESSION_TOKEN_ID', NEW.session_token_id);
    RETURN NEW;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.capture_audit_fixture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$ BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RETURN NEW;
    END IF;
    PERFORM cms_leave_test_cleanup.record_fixture_row('AUDIT_EVENTS', NEW.id);
    PERFORM cms_leave_test_cleanup.record_fixture_reference(
        'AUDIT_CORRELATION_ID', NEW.correlation_id);
    RETURN NEW;
END; $function$;

ALTER FUNCTION cms_leave_test_cleanup.active_fixture_run() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.record_fixture_row(varchar, bigint) OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.record_fixture_reference(varchar, varchar) OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.capture_users_fixture() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.capture_admins_fixture() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.capture_students_fixture() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.capture_credentials_fixture() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.capture_sessions_fixture() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.capture_proof_fixture() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.capture_audit_fixture() OWNER TO cms_leave_test_cleanup_owner;
CREATE TRIGGER trg_fixture_users_provenance AFTER INSERT ON public.users
FOR EACH ROW EXECUTE FUNCTION cms_leave_test_cleanup.capture_users_fixture();
CREATE TRIGGER trg_fixture_admins_provenance AFTER INSERT ON public.admins
FOR EACH ROW EXECUTE FUNCTION cms_leave_test_cleanup.capture_admins_fixture();
CREATE TRIGGER trg_fixture_students_provenance AFTER INSERT ON public.students
FOR EACH ROW EXECUTE FUNCTION cms_leave_test_cleanup.capture_students_fixture();
CREATE TRIGGER trg_fixture_credentials_provenance AFTER INSERT
ON public.student_access_credentials
FOR EACH ROW EXECUTE FUNCTION cms_leave_test_cleanup.capture_credentials_fixture();
CREATE TRIGGER trg_fixture_sessions_provenance AFTER INSERT ON public.auth_sessions
FOR EACH ROW EXECUTE FUNCTION cms_leave_test_cleanup.capture_sessions_fixture();
CREATE TRIGGER trg_fixture_proof_provenance AFTER INSERT
ON public.admin_reauthentication_proof_consumptions
FOR EACH ROW EXECUTE FUNCTION cms_leave_test_cleanup.capture_proof_fixture();
CREATE TRIGGER trg_fixture_audit_provenance AFTER INSERT
ON public.student_access_credential_audit_events
FOR EACH ROW EXECUTE FUNCTION cms_leave_test_cleanup.capture_audit_fixture();

CREATE FUNCTION cms_leave_test_cleanup.begin_fixture()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE
    v_run_id uuid := pg_catalog.gen_random_uuid();
    v_backend_start timestamptz;
    v_existing_lease timestamptz;
BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RAISE EXCEPTION 'FIXTURE_SESSION_ROLE_NOT_APPROVED';
    END IF;
    v_backend_start := cms_leave_test_cleanup.current_backend_start();
    SELECT lease_expires_at INTO v_existing_lease
    FROM cms_leave_test_cleanup.fixture_manifest
    WHERE backend_pid = pg_catalog.pg_backend_pid()
      AND backend_start = v_backend_start
      AND database_name = current_database()
      AND login_role = session_user
      AND state IN ('OPEN', 'SEALED');
    IF v_existing_lease IS NOT NULL THEN
        IF v_existing_lease <= pg_catalog.clock_timestamp() THEN
            RAISE EXCEPTION 'FIXTURE_SESSION_LEASE_EXPIRED';
        END IF;
        RAISE EXCEPTION 'FIXTURE_SESSION_ALREADY_ACTIVE';
    END IF;
    INSERT INTO cms_leave_test_cleanup.fixture_manifest
        (run_id, backend_pid, backend_start, login_role, database_name,
         state, lease_expires_at)
    VALUES (v_run_id, pg_catalog.pg_backend_pid(), v_backend_start, session_user,
            current_database(), 'OPEN',
            pg_catalog.clock_timestamp() + interval '15 minutes');
    RETURN v_run_id;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.seal_fixture(p_run_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE v_backend_start timestamptz;
BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RAISE EXCEPTION 'FIXTURE_SESSION_ROLE_NOT_APPROVED';
    END IF;
    v_backend_start := cms_leave_test_cleanup.current_backend_start();
    UPDATE cms_leave_test_cleanup.fixture_manifest
    SET state = 'SEALED', sealed_at = pg_catalog.clock_timestamp(),
        lease_expires_at = pg_catalog.clock_timestamp() + interval '15 minutes'
    WHERE run_id = p_run_id
      AND backend_pid = pg_catalog.pg_backend_pid()
      AND backend_start = v_backend_start
      AND login_role = session_user
      AND database_name = current_database()
      AND state = 'OPEN'
      AND lease_expires_at > pg_catalog.clock_timestamp();
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FIXTURE_NOT_OPEN_OR_EXPIRED_OR_NOT_OWNED_BY_SESSION';
    END IF;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.renew_fixture(p_run_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE v_backend_start timestamptz;
BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RAISE EXCEPTION 'FIXTURE_SESSION_ROLE_NOT_APPROVED';
    END IF;
    v_backend_start := cms_leave_test_cleanup.current_backend_start();
    UPDATE cms_leave_test_cleanup.fixture_manifest
    SET lease_expires_at = pg_catalog.clock_timestamp() + interval '15 minutes'
    WHERE run_id = p_run_id
      AND backend_pid = pg_catalog.pg_backend_pid()
      AND backend_start = v_backend_start
      AND login_role = session_user
      AND database_name = current_database()
      AND state IN ('OPEN', 'SEALED')
      AND lease_expires_at > pg_catalog.clock_timestamp();
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FIXTURE_LEASE_EXPIRED_OR_NOT_OWNED_BY_SESSION';
    END IF;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.delete_manifest_records(p_run_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE
    v_expected bigint;
    v_deleted bigint;
BEGIN
    SELECT count(*) INTO v_expected
    FROM cms_leave_test_cleanup.fixture_owned_references
    WHERE run_id = p_run_id AND reference_kind = 'PROOF_JTI';
    DELETE FROM public.admin_reauthentication_proof_consumptions p
    USING cms_leave_test_cleanup.fixture_owned_references f
    WHERE f.run_id = p_run_id AND f.reference_kind = 'PROOF_JTI'
      AND p.proof_jti = f.reference_value;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    IF v_deleted <> v_expected THEN
        RAISE EXCEPTION 'FIXTURE_PROOF_CLEANUP_INCOMPLETE';
    END IF;

    SELECT count(*) INTO v_expected
    FROM cms_leave_test_cleanup.fixture_owned_rows
    WHERE run_id = p_run_id
      AND object_kind = 'STUDENT_ACCESS_CREDENTIALS';
    DELETE FROM public.student_access_credentials c
    USING cms_leave_test_cleanup.fixture_owned_rows f
    WHERE f.run_id = p_run_id
      AND f.object_kind = 'STUDENT_ACCESS_CREDENTIALS'
      AND c.id = f.row_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    IF v_deleted <> v_expected THEN
        RAISE EXCEPTION 'FIXTURE_CREDENTIAL_CLEANUP_INCOMPLETE';
    END IF;

    SELECT count(*) INTO v_expected
    FROM cms_leave_test_cleanup.fixture_owned_rows
    WHERE run_id = p_run_id AND object_kind = 'AUTH_SESSIONS';
    DELETE FROM public.auth_sessions s
    USING cms_leave_test_cleanup.fixture_owned_rows f
    WHERE f.run_id = p_run_id AND f.object_kind = 'AUTH_SESSIONS'
      AND s.id = f.row_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    IF v_deleted <> v_expected THEN
        RAISE EXCEPTION 'FIXTURE_SESSION_CLEANUP_INCOMPLETE';
    END IF;

    SELECT count(*) INTO v_expected
    FROM cms_leave_test_cleanup.fixture_owned_rows
    WHERE run_id = p_run_id AND object_kind = 'AUDIT_EVENTS';
    DELETE FROM public.student_access_credential_audit_events a
    USING cms_leave_test_cleanup.fixture_owned_rows f
    WHERE f.run_id = p_run_id AND f.object_kind = 'AUDIT_EVENTS'
      AND a.id = f.row_id
      AND EXISTS (
          SELECT 1
          FROM cms_leave_test_cleanup.fixture_owned_references r
          WHERE r.run_id = p_run_id
            AND r.reference_kind = 'AUDIT_CORRELATION_ID'
            AND r.reference_value = a.correlation_id
      );
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    IF v_deleted <> v_expected THEN
        RAISE EXCEPTION 'FIXTURE_AUDIT_CLEANUP_INCOMPLETE';
    END IF;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.recover_expired_fixture(p_run_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE
    v_backend_pid integer;
    v_backend_start timestamptz;
    v_database_name name;
BEGIN
    IF session_user = 'cms_leave_test_it'
            OR NOT pg_catalog.has_function_privilege(
                session_user,
                'cms_leave_test_cleanup.recover_expired_fixture(uuid)',
                'EXECUTE') THEN
        RAISE EXCEPTION 'FIXTURE_RECOVERY_AUTHORITY_REQUIRED';
    END IF;

    SELECT backend_pid, backend_start, database_name
    INTO v_backend_pid, v_backend_start, v_database_name
    FROM cms_leave_test_cleanup.fixture_manifest
    WHERE run_id = p_run_id
      AND state IN ('OPEN', 'SEALED')
      AND lease_expires_at <= pg_catalog.clock_timestamp()
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FIXTURE_NOT_EXPIRED_OR_ALREADY_RECOVERED';
    END IF;

    IF v_database_name IS NULL
            OR v_database_name <> pg_catalog.current_database() THEN
        RAISE EXCEPTION 'FIXTURE_MANIFEST_DATABASE_MISMATCH';
    END IF;

    IF cms_leave_test_cleanup.recorded_backend_active(p_run_id) THEN
        RAISE EXCEPTION 'FIXTURE_ORIGINAL_BACKEND_STILL_ACTIVE';
    END IF;

    PERFORM cms_leave_test_cleanup.delete_manifest_records(p_run_id);
    DELETE FROM cms_leave_test_cleanup.fixture_owned_references
    WHERE run_id = p_run_id;
    -- Retain principal provenance until the DBA restores the isolated baseline.
    DELETE FROM cms_leave_test_cleanup.fixture_owned_rows
    WHERE run_id = p_run_id AND object_kind IN ('AUTH_SESSIONS', 'STUDENT_ACCESS_CREDENTIALS', 'AUDIT_EVENTS');
    UPDATE cms_leave_test_cleanup.fixture_manifest
    SET state = 'RECOVERED',
        recovered_at = pg_catalog.clock_timestamp(),
        recovered_by = session_user,
        recovery_outcome = 'SUCCESS'
    WHERE run_id = p_run_id;
END; $function$;

CREATE FUNCTION cms_leave_test_cleanup.cleanup_fixture(p_run_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, cms_leave_test_cleanup, pg_temp
AS $function$
DECLARE
    v_backend_start timestamptz;
BEGIN
    IF session_user <> 'cms_leave_test_it' THEN
        RAISE EXCEPTION 'FIXTURE_SESSION_ROLE_NOT_APPROVED';
    END IF;
    v_backend_start := cms_leave_test_cleanup.current_backend_start();
    PERFORM 1 FROM cms_leave_test_cleanup.fixture_manifest
    WHERE run_id = p_run_id
      AND backend_pid = pg_catalog.pg_backend_pid()
      AND backend_start = v_backend_start
      AND login_role = session_user
      AND database_name = current_database()
      AND state = 'SEALED'
      AND lease_expires_at > pg_catalog.clock_timestamp()
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FIXTURE_NOT_SEALED_OR_EXPIRED_OR_NOT_OWNED_BY_SESSION';
    END IF;
    PERFORM cms_leave_test_cleanup.delete_manifest_records(p_run_id);
    DELETE FROM cms_leave_test_cleanup.fixture_owned_references
    WHERE run_id = p_run_id;
    -- Retain principal provenance until the DBA restores the isolated baseline.
    DELETE FROM cms_leave_test_cleanup.fixture_owned_rows
    WHERE run_id = p_run_id AND object_kind IN ('AUTH_SESSIONS', 'STUDENT_ACCESS_CREDENTIALS', 'AUDIT_EVENTS');
    UPDATE cms_leave_test_cleanup.fixture_manifest
    SET state = 'CLEANED', cleaned_at = pg_catalog.clock_timestamp()
    WHERE run_id = p_run_id;
END; $function$;

ALTER FUNCTION cms_leave_test_cleanup.begin_fixture() OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.seal_fixture(uuid) OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.renew_fixture(uuid) OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.delete_manifest_records(uuid) OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.recover_expired_fixture(uuid) OWNER TO cms_leave_test_cleanup_owner;
ALTER FUNCTION cms_leave_test_cleanup.cleanup_fixture(uuid) OWNER TO cms_leave_test_cleanup_owner;

-- These two statistics helpers intentionally remain owned by the installing
-- superuser.  They are the only narrow statistics-visibility boundary; do not
-- transfer them to either NOLOGIN cleanup role.

REVOKE ALL ON FUNCTION cms_leave_test_cleanup.active_fixture_run() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.current_backend_start() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.recorded_backend_active(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.record_fixture_row(varchar, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.record_fixture_reference(varchar, varchar) FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.capture_users_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.capture_admins_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.capture_students_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.capture_credentials_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.capture_sessions_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.capture_proof_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.capture_audit_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.delete_manifest_records(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.recover_expired_fixture(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.begin_fixture() FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.seal_fixture(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.renew_fixture(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION cms_leave_test_cleanup.cleanup_fixture(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION cms_leave_test_cleanup.begin_fixture() TO cms_leave_test_it;
GRANT EXECUTE ON FUNCTION cms_leave_test_cleanup.seal_fixture(uuid) TO cms_leave_test_it;
GRANT EXECUTE ON FUNCTION cms_leave_test_cleanup.renew_fixture(uuid) TO cms_leave_test_it;
GRANT EXECUTE ON FUNCTION cms_leave_test_cleanup.cleanup_fixture(uuid) TO cms_leave_test_it;
GRANT EXECUTE ON FUNCTION cms_leave_test_cleanup.current_backend_start()
    TO cms_leave_test_cleanup_owner;
GRANT EXECUTE ON FUNCTION cms_leave_test_cleanup.recorded_backend_active(uuid)
    TO cms_leave_test_cleanup_owner;
GRANT EXECUTE ON FUNCTION cms_leave_test_cleanup.recover_expired_fixture(uuid)
    TO cms_leave_test_cleanup_recovery;

-- Post-install verification is part of the same transaction. Any unexpected
-- role attribute, membership, or ownership aborts the installation.
DO $post_install$
DECLARE
    v_owner_oid oid;
    v_stats_owner_oid oid;
BEGIN
    SELECT oid INTO v_owner_oid
    FROM pg_catalog.pg_roles
    WHERE rolname = 'cms_leave_test_cleanup_owner'
      AND rolcanlogin = false
      AND rolinherit = false
      AND rolsuper = false
      AND rolcreatedb = false
      AND rolcreaterole = false
      AND rolreplication = false
      AND rolbypassrls = false;
    IF v_owner_oid IS NULL THEN
        RAISE EXCEPTION 'FIXTURE_CLEANUP_OWNER_ATTRIBUTES_INVALID';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles
        WHERE rolname = 'cms_leave_test_cleanup_recovery'
          AND NOT rolcanlogin
          AND NOT rolinherit
          AND NOT rolsuper
          AND NOT rolcreatedb
          AND NOT rolcreaterole
          AND NOT rolreplication
          AND NOT rolbypassrls
    ) THEN
        RAISE EXCEPTION 'FIXTURE_RECOVERY_ROLE_ATTRIBUTES_INVALID';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members
               WHERE member = v_owner_oid OR roleid = v_owner_oid) THEN
        RAISE EXCEPTION 'FIXTURE_CLEANUP_OWNER_MEMBERSHIP_INVALID';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_auth_members m
        JOIN pg_catalog.pg_roles r ON r.oid = m.member OR r.oid = m.roleid
        WHERE r.rolname = 'cms_leave_test_cleanup_recovery'
    ) THEN
        RAISE EXCEPTION 'FIXTURE_RECOVERY_ROLE_MEMBERSHIP_INVALID';
    END IF;
    IF pg_catalog.has_function_privilege(
            'cms_leave_test_it',
            'cms_leave_test_cleanup.recover_expired_fixture(uuid)',
            'EXECUTE') THEN
        RAISE EXCEPTION 'FIXTURE_INTEGRATION_ROLE_RECOVERY_EXECUTE_INVALID';
    END IF;

    SELECT p.proowner INTO v_stats_owner_oid
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
    WHERE p.oid = pg_catalog.to_regprocedure(
              'cms_leave_test_cleanup.current_backend_start()')
      AND n.nspname = 'cms_leave_test_cleanup'
      AND p.prosecdef
      AND r.rolsuper;
    IF v_stats_owner_oid IS NULL OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc p
        WHERE p.oid = pg_catalog.to_regprocedure(
                  'cms_leave_test_cleanup.recorded_backend_active(uuid)')
          AND p.proowner = v_stats_owner_oid
          AND p.prosecdef
    ) THEN
        RAISE EXCEPTION 'FIXTURE_STATISTICS_HELPER_OWNER_INVALID';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc p
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(p.proacl,
                pg_catalog.acldefault('f'::"char", p.proowner))) x
        WHERE p.oid IN (
                  pg_catalog.to_regprocedure(
                      'cms_leave_test_cleanup.current_backend_start()'),
                  pg_catalog.to_regprocedure(
                      'cms_leave_test_cleanup.recorded_backend_active(uuid)'))
          AND (x.grantee = 0
               OR x.grantee NOT IN (v_stats_owner_oid, v_owner_oid)
               OR x.privilege_type <> 'EXECUTE'
               OR x.is_grantable)
    ) THEN
        RAISE EXCEPTION 'FIXTURE_STATISTICS_HELPER_ACL_INVALID';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_database WHERE datdba = v_owner_oid)
            OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace
                       WHERE nspowner = v_owner_oid AND nspname <> 'cms_leave_test_cleanup')
            OR EXISTS (
                SELECT 1
                FROM pg_catalog.pg_class c
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                WHERE c.relowner = v_owner_oid AND n.nspname = 'public'
            )
            OR EXISTS (
                SELECT 1
                FROM pg_catalog.pg_proc p
                JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
                WHERE p.proowner = v_owner_oid AND n.nspname = 'public'
            )
            OR EXISTS (
                SELECT 1
                FROM pg_catalog.pg_type t
                JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
                WHERE t.typowner = v_owner_oid AND n.nspname = 'public'
                  AND t.typisdefined
            ) THEN
        RAISE EXCEPTION 'FIXTURE_CLEANUP_OWNER_APPLICATION_OWNERSHIP_INVALID';
    END IF;
END
$post_install$;

-- No manifest-table DML or direct application-table DELETE is granted to the
-- integration role. Cleanup runs only through trigger-recorded provenance.

COMMIT;
