import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import { request } from '@playwright/test';
import { resolveV92ApiUrl } from './api-url.mjs';

const apiBase = process.env.V92_ACCEPTANCE_API_BASE_URL;
const targetDatabase = process.env.V92_ACCEPTANCE_TARGET_DATABASE;
const stateDirectory = process.env.QA_LOCAL_STATE_DIR;
const adminAEmail = process.env.QUICK_ACCESS_LOCAL_ADMIN_EMAIL;
const adminAPassword = process.env.QUICK_ACCESS_LOCAL_ADMIN_PASSWORD;
const superAdminEmail = process.env.V92_SUPERADMIN_EMAIL;
const superAdminPassword = process.env.V92_SUPERADMIN_PASSWORD;
const hierarchySelection = process.env.V92_ACCEPTANCE_HIERARCHY ?? '';
const helper = path.resolve(
  process.env.V92_FRONTEND_REPO ?? process.cwd(),
  '../class-management-system/scripts/student-quick-access-local/store-v92-acceptance-secret.swift',
);
const service = 'CampusEdgePro.V92AuthenticatedAcceptance';
let stage = 'INPUT_GUARD';
let sessionCleanupStatus = 'not_assessed';
const safeAuthenticationErrorCodes = new Set([
  'AUTHENTICATION_FAILED',
  'INVALID_CREDENTIALS',
  'ACCOUNT_DISABLED',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'VALIDATION_FAILED',
]);

const requiredInputs = [
  ['V92_ACCEPTANCE_API_BASE_URL', apiBase],
  ['V92_ACCEPTANCE_TARGET_DATABASE', targetDatabase],
  ['QA_LOCAL_STATE_DIR', stateDirectory],
  ['QUICK_ACCESS_LOCAL_ADMIN_EMAIL', adminAEmail],
  ['QUICK_ACCESS_LOCAL_ADMIN_PASSWORD', adminAPassword],
  ['V92_SUPERADMIN_EMAIL', superAdminEmail],
  ['V92_SUPERADMIN_PASSWORD', superAdminPassword],
];

function validateInputContract(reportPresent = false) {
  const missing = [];
  for (const [name, value] of requiredInputs) {
    const present = typeof value === 'string' && value.trim().length > 0;
    if (reportPresent || !present) {
      const write = present ? console.log : console.error;
      write(`V92_INPUT_GUARD|variable=${name}|status=${present ? 'PRESENT' : 'MISSING'}`);
    }
    if (!present) missing.push(name);
  }
  if (missing.length > 0) throw new Error('REQUIRED_INPUT_MISSING');
}

function dataOf(payload) {
  return payload && Object.hasOwn(payload, 'data') ? payload.data : payload;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeAuthenticationErrorCode(payload) {
  const candidate = isRecord(payload) && typeof payload.code === 'string'
    ? payload.code
    : null;
  if (candidate === null) return 'NOT_PROVIDED';
  return safeAuthenticationErrorCodes.has(candidate) ? candidate : 'UNRECOGNIZED';
}

function safeAuthenticationFailureOrigin(payload) {
  if (!isRecord(payload) || typeof payload.message !== 'string') return 'UNCLASSIFIED';
  if (payload.message === 'Invalid email or password') return 'AUTH_SERVICE_BAD_CREDENTIALS';
  if (payload.message === 'Unauthorized') return 'SPRING_SECURITY_ENTRY_POINT';
  return 'OTHER_ERROR_ENVELOPE';
}

async function readJsonSafely(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function reportAuthenticationDiagnostic({
  role,
  stage: authStage,
  status,
  code = 'NONE',
  expectedStructure,
  responseStructure = 'NOT_CHECKED',
  identity = 'NOT_CHECKED',
  tenantLink = 'NOT_APPLICABLE',
  failureOrigin = 'NONE',
  sessionCleanup = 'NOT_APPLICABLE',
}) {
  console.error(
    `V92_AUTH_DIAGNOSTIC|operator_role=${role}|stage=${authStage}`
      + `|http_status=${status}|application_error_code=${code}`
      + `|expected_response_structure=${expectedStructure}`
      + `|response_structure=${responseStructure}|identity=${identity}`
      + `|tenant_link=${tenantLink}|failure_origin=${failureOrigin}`
      + `|session_cleanup=${sessionCleanup}|secrets=not_printed`,
  );
}

function rowsOf(payload) {
  const data = dataOf(payload);
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.content)) return data.content;
  throw new Error('API_LIST_SHAPE_REJECTED');
}

async function jsonResponse(response, expectedStatuses, reason, method, endpoint) {
  if (!expectedStatuses.includes(response.status())) {
    const status = response.status();
    const payload = await readJsonSafely(response);
    const code = isRecord(payload) && typeof payload.code === 'string'
      && /^[A-Z][A-Z0-9_]{1,63}$/.test(payload.code)
      && ['STUDENT_FINANCIAL_HISTORY', 'VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'RATE_LIMITED'].includes(payload.code)
      ? payload.code : 'NOT_PROVIDED';
    const category = status === 400 ? 'VALIDATION' : status === 401 ? 'AUTHENTICATION'
      : status === 403 ? 'AUTHORIZATION' : status === 404 ? 'RESOURCE_OR_ROUTE_NOT_FOUND'
        : status === 409 ? 'CONFLICT' : status >= 500 ? 'SERVER' : 'UNEXPECTED_STATUS';
    const path = endpoint.split('?')[0].replace(/\/[0-9]+(?=\/|$)/g, '/{id}');
    console.error(`V92_FIXTURE_API_FAILURE|operation=${reason}|method=${method}|path=${path}|http_status=${status}|application_error_code=${code}|category=${category}|secrets=not_printed`);
    throw new Error(`${reason}|HTTP_${response.status()}`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error(`${reason}|RESPONSE_FORMAT_REJECTED`);
  }
}

async function login(email, password, expectedRole) {
  const anonymousContext = await request.newContext({ baseURL: apiBase });
  let response;
  try {
    response = await anonymousContext.post(resolveV92ApiUrl(apiBase, '/auth/login'), { data: { email, password } });
  } catch {
    reportAuthenticationDiagnostic({
      role: expectedRole,
      stage: 'LOGIN',
      status: 'NO_RESPONSE',
      code: 'UNAVAILABLE',
      expectedStructure: 'NOT_RECEIVED',
      responseStructure: 'NO_RESPONSE',
    });
    await anonymousContext.dispose();
    throw new Error('OPERATOR_AUTHENTICATION_UNAVAILABLE');
  }

  const status = response.status();
  const payload = await readJsonSafely(response);
  const responseEnvelopeValid = isRecord(payload)
    && typeof payload.success === 'boolean'
    && typeof payload.message === 'string';
  if (status !== 200) {
    reportAuthenticationDiagnostic({
      role: expectedRole,
      stage: 'LOGIN',
      status,
      code: safeAuthenticationErrorCode(payload),
      expectedStructure: 'NOT_RECEIVED',
      responseStructure: responseEnvelopeValid ? 'ERROR_ENVELOPE' : 'INVALID',
      failureOrigin: safeAuthenticationFailureOrigin(payload),
    });
    await anonymousContext.dispose();
    throw new Error('OPERATOR_AUTHENTICATION_REJECTED');
  }

  const loginData = dataOf(payload);
  const token = isRecord(loginData) ? loginData.accessToken : null;
  const refreshToken = isRecord(loginData) ? loginData.refreshToken : null;
  if (!responseEnvelopeValid || payload.success !== true
      || typeof token !== 'string' || token.length < 32
      || typeof refreshToken !== 'string' || refreshToken.length === 0) {
    const sessionCleanup = typeof token === 'string'
      ? (await revokeTokenBestEffort(token) ? 'REVOKED' : 'FAILED')
      : 'UNKNOWN';
    reportAuthenticationDiagnostic({
      role: expectedRole,
      stage: 'LOGIN',
      status,
      code: safeAuthenticationErrorCode(payload),
      expectedStructure: 'INVALID',
      responseStructure: responseEnvelopeValid ? 'PARTIAL' : 'INVALID',
      sessionCleanup,
    });
    await anonymousContext.dispose();
    throw new Error('OPERATOR_AUTH_RESPONSE_INVALID');
  }

  let claims;
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    const sessionCleanup = await revokeTokenBestEffort(token) ? 'REVOKED' : 'FAILED';
    reportAuthenticationDiagnostic({
      role: expectedRole,
      stage: 'LOGIN',
      status,
      expectedStructure: 'INVALID',
      responseStructure: 'TOKEN_CLAIMS_INVALID',
      sessionCleanup,
    });
    await anonymousContext.dispose();
    throw new Error('OPERATOR_AUTH_CLAIMS_INVALID');
  }
  await anonymousContext.dispose();
  if (claims.role !== expectedRole) {
    const sessionCleanup = await revokeTokenBestEffort(token) ? 'REVOKED' : 'FAILED';
    reportAuthenticationDiagnostic({
      role: expectedRole,
      stage: 'LOGIN',
      status,
      expectedStructure: 'INVALID',
      responseStructure: 'VALID',
      identity: 'ROLE_MISMATCH',
      sessionCleanup,
    });
    throw new Error('OPERATOR_AUTH_ROLE_REJECTED');
  }

  reportAuthenticationDiagnostic({
    role: expectedRole,
    stage: 'LOGIN',
    status,
    expectedStructure: 'VALID',
    responseStructure: 'VALID',
    identity: 'ROLE_MATCH',
  });
  return request.newContext({
    baseURL: apiBase,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
}

async function revokeTokenBestEffort(token) {
  let context;
  try {
    context = await request.newContext({
      baseURL: apiBase,
      extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
    const response = await context.post(resolveV92ApiUrl(apiBase, '/auth/logout'));
    return response.status() === 200;
  } catch {
    // Never disclose the token or transport exception; the caller reports cleanup uncertainty.
    return false;
  } finally {
    if (context) await context.dispose();
  }
}

async function verifyOperatorProfile(context, expectedRole, expectedEmail) {
  let response;
  try {
    response = await context.get(resolveV92ApiUrl(apiBase, '/profile'));
  } catch {
    reportAuthenticationDiagnostic({
      role: expectedRole,
      stage: 'PROFILE',
      status: 'NO_RESPONSE',
      code: 'UNAVAILABLE',
      expectedStructure: 'NOT_RECEIVED',
      responseStructure: 'NO_RESPONSE',
    });
    throw new Error('OPERATOR_PROFILE_UNAVAILABLE');
  }
  const status = response.status();
  const payload = await readJsonSafely(response);
  const profile = dataOf(payload);
  const envelopeValid = isRecord(payload)
    && payload.success === true
    && typeof payload.message === 'string';
  const identityMatches = isRecord(profile)
    && typeof profile.email === 'string'
    && profile.email.toLowerCase() === expectedEmail.trim().toLowerCase()
    && profile.role === expectedRole
    && profile.isActive === true;
  const tenantLinkMatches = expectedRole !== 'ADMIN'
    || (typeof profile?.institutionCode === 'string' && profile.institutionCode.length > 0);
  if (status !== 200 || !envelopeValid || !identityMatches || !tenantLinkMatches) {
    reportAuthenticationDiagnostic({
      role: expectedRole,
      stage: 'PROFILE',
      status,
      code: safeAuthenticationErrorCode(payload),
      expectedStructure: 'VALID',
      responseStructure: envelopeValid ? 'VALID' : 'INVALID',
      identity: identityMatches ? 'MATCH' : 'MISMATCH',
      tenantLink: expectedRole === 'ADMIN'
        ? (tenantLinkMatches ? 'VERIFIED' : 'MISMATCH')
        : 'NOT_APPLICABLE',
    });
    throw new Error('OPERATOR_PROFILE_REJECTED');
  }
  reportAuthenticationDiagnostic({
    role: expectedRole,
    stage: 'PROFILE',
    status,
    expectedStructure: 'VALID',
    responseStructure: 'VALID',
    identity: 'MATCH',
    tenantLink: expectedRole === 'ADMIN' ? 'VERIFIED' : 'NOT_APPLICABLE',
  });
}

async function logoutOperator(context, role) {
  let response;
  try {
    response = await context.post(resolveV92ApiUrl(apiBase, '/auth/logout'));
  } catch {
    reportAuthenticationDiagnostic({
      role,
      stage: 'SESSION_CLEANUP',
      status: 'NO_RESPONSE',
      code: 'UNAVAILABLE',
      expectedStructure: 'NOT_RECEIVED',
      responseStructure: 'NO_RESPONSE',
    });
    throw new Error('OPERATOR_SESSION_CLEANUP_FAILED');
  }
  const status = response.status();
  const payload = await readJsonSafely(response);
  const valid = status === 200 && isRecord(payload)
    && payload.success === true && typeof payload.message === 'string';
  reportAuthenticationDiagnostic({
    role,
    stage: 'SESSION_CLEANUP',
    status,
    code: safeAuthenticationErrorCode(payload),
    expectedStructure: 'VALID',
    responseStructure: valid ? 'VALID' : 'INVALID',
  });
  if (!valid) throw new Error('OPERATOR_SESSION_CLEANUP_FAILED');
  let postLogout;
  try {
    postLogout = await context.get(resolveV92ApiUrl(apiBase, '/profile'));
  } catch {
    throw new Error('OPERATOR_SESSION_REVOCATION_UNVERIFIED');
  }
  if (![401, 403].includes(postLogout.status())) throw new Error('OPERATOR_SESSION_REVOCATION_UNVERIFIED');
}

async function authenticateOperatorsOnly() {
  let activeContext = null;
  try {
    stage = 'AUTHENTICATE_ADMIN';
    activeContext = await login(adminAEmail, adminAPassword, 'ADMIN');
    await verifyOperatorProfile(activeContext, 'ADMIN', adminAEmail);
    await logoutOperator(activeContext, 'ADMIN');
    await activeContext.dispose();
    activeContext = null;

    stage = 'AUTHENTICATE_SUPERADMIN';
    activeContext = await login(superAdminEmail, superAdminPassword, 'SUPER_ADMIN');
    await verifyOperatorProfile(activeContext, 'SUPER_ADMIN', superAdminEmail);
    await logoutOperator(activeContext, 'SUPER_ADMIN');
    await activeContext.dispose();
    activeContext = null;
    console.log('V92_OPERATOR_AUTH|PASS|admin=verified|superadmin=verified|sessions=revoked|fixture_writes=none|secrets=not_printed');
  } finally {
    if (activeContext) {
      try {
        await logoutOperator(activeContext, stage === 'AUTHENTICATE_ADMIN' ? 'ADMIN' : 'SUPER_ADMIN');
      } catch {
        // A failure marker has already been emitted; don't print response content or token data.
      }
      await activeContext.dispose();
    }
  }
}

async function authenticateOperatorsForFixtures() {
  stage = 'AUTHENTICATE_ADMIN';
  const admin = await login(adminAEmail, adminAPassword, 'ADMIN');
  try {
    await verifyOperatorProfile(admin, 'ADMIN', adminAEmail);
    stage = 'AUTHENTICATE_SUPERADMIN';
    const superAdmin = await login(superAdminEmail, superAdminPassword, 'SUPER_ADMIN');
    try {
      await verifyOperatorProfile(superAdmin, 'SUPER_ADMIN', superAdminEmail);
    } catch (error) {
      await closeOperator(superAdmin, 'SUPER_ADMIN');
      throw error;
    }
    return { admin, superAdmin };
  } catch (error) {
    try {
      await logoutOperator(admin, 'ADMIN');
    } catch {
      // The diagnostic records cleanup failure; don't replace the authentication cause.
    } finally {
      await admin.dispose();
    }
    throw error;
  }
}

async function closeOperator(context, role) {
  if (!context) return;
  try {
    await logoutOperator(context, role);
  } finally {
    await context.dispose();
  }
}

async function call(context, method, endpoint, body, statuses, reason, headers) {
  let response;
  try {
    response = await context.fetch(resolveV92ApiUrl(apiBase, endpoint), {
      method,
      ...(body === undefined ? {} : { data: body }),
      ...(headers === undefined ? {} : { headers }),
    });
  } catch {
    console.error(`V92_FIXTURE_API_FAILURE|operation=${reason}|method=${method}|http_status=NO_RESPONSE|application_error_code=NOT_PROVIDED|category=TRANSPORT|secrets=not_printed`);
    throw new Error(`${reason}|TRANSPORT_FAILED`);
  }
  return jsonResponse(response, statuses, reason, method, endpoint);
}

async function list(context, endpoint) {
  return rowsOf(await call(context, 'GET', endpoint, undefined, [200], 'API_DISCOVERY_FAILED'));
}

function idOf(payload) {
  const data = dataOf(payload);
  const id = data?.id ?? data?.studentId ?? data?.teacherId ?? data?.adminId;
  if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) throw new Error('CREATED_FIXTURE_ID_MISSING');
  return Number(id);
}

function uniqueRunId() {
  return randomBytes(6).toString('hex');
}

function newPassword() {
  return randomBytes(32).toString('base64url');
}

function storeSecret(account, secret) {
  const result = spawnSync('swift', [helper, service, account], {
    input: secret,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 30_000,
  });
  if (result.status !== 0 || !result.stdout.includes('V92_KEYCHAIN_STORE|PASS|')) {
    throw new Error('SECURE_CREDENTIAL_STORAGE_FAILED');
  }
}

async function createStudent(context, academic, runId, slug) {
  const displayName = `V92 ${slug} ${runId}`;
  const email = `v92-${runId}-${slug.toLowerCase().replaceAll('_', '-')}@example.invalid`;
  const response = await call(context, 'POST', '/students', {
    name: displayName,
    email,
    academicYearId: academic.yearId,
    classId: academic.classId,
    sectionId: academic.sectionId,
    discountType: 'NONE',
    discountValue: 0,
  }, [201], 'STUDENT_FIXTURE_CREATE_FAILED');
  return { id: idOf(response), email, displayName };
}

async function findAutomaticFeeAssignment(context, studentId) {
  const matches = (await list(context, '/student-fees'))
    .filter(fee => Number(fee.studentId) === Number(studentId));
  if (matches.length !== 1 || !Number.isSafeInteger(Number(matches[0].id))) {
    throw new Error('AUTOMATIC_FEE_ASSIGNMENT_CARDINALITY_REJECTED');
  }
  return Number(matches[0].id);
}

async function createPayment(context, studentFeeId, amount, paymentType, runId) {
  const response = await call(context, 'POST', '/fee-payments', {
    studentFeeId,
    amount,
    paymentDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'CASH',
    paymentType,
    discountType: 'NONE',
    discountValue: 0,
    notes: `V92 synthetic acceptance ${runId}`,
  }, [201], 'PAYMENT_FIXTURE_CREATE_FAILED', {
    'Idempotency-Key': randomUUID(),
  });
  return idOf(response);
}

async function getReceipt(context, studentFeeId) {
  const payload = await call(context, 'GET', `/student-fees/${studentFeeId}/receipts`, undefined, [200], 'RECEIPT_FIXTURE_LOOKUP_FAILED');
  const receipts = rowsOf(payload);
  if (receipts.length !== 1 || !Number.isSafeInteger(Number(receipts[0].id))) {
    throw new Error('RECEIPT_FIXTURE_CARDINALITY_REJECTED');
  }
  return Number(receipts[0].id);
}

async function setInactive(context, studentId) {
  await call(context, 'PATCH', `/students/${studentId}/status`, { isActive: false }, [200], 'STUDENT_DEACTIVATION_FAILED');
}

function storePassword(account, password) {
  storeSecret(account, password);
  return account;
}

async function discoverTenantA(admin) {
  const years = (await list(admin, '/academic-years')).filter(year => year.isActive === true);
  const current = years.filter(year => year.isCurrent === true);
  const selectedYears = current.length === 1 ? current : years.length === 1 ? years : [];
  if (selectedYears.length !== 1) throw new Error('TENANT_A_ACTIVE_YEAR_SELECTION_REQUIRED');
  const year = selectedYears[0];
  const classes = (await list(admin, '/classes')).filter(item => Number(item.academicYearId) === Number(year.id));
  const eligible = [];
  const fees = await list(admin, `/fee-structures?academicYearId=${encodeURIComponent(year.id)}`);
  for (const classroom of classes) {
    const sections = await list(admin, `/sections?classId=${encodeURIComponent(classroom.id)}`);
    for (const section of sections.filter(item => Number(item.classId) === Number(classroom.id))) {
      const feeMatches = fees.filter(item => Number(item.academicYearId) === Number(year.id)
        && Number(item.classId) === Number(classroom.id) && item.isActive === true
        && Number(item.feeAmount) > 0);
      for (const fee of feeMatches) eligible.push({ year, classroom, section, fee });
    }
  }
  const selected = selectHierarchy(eligible);
  if (!selected) throw new Error('TENANT_A_ACADEMIC_FIXTURE_SELECTION_REQUIRED');
  const permissions = await list(admin, '/permissions');
  const deletePermission = permissions.filter(permission => permission.code === 'STUDENT_DELETE');
  const viewPermission = permissions.filter(permission => permission.code === 'STUDENT_VIEW_NAME');
  if (deletePermission.length !== 1 || viewPermission.length !== 1) throw new Error('TEACHER_PERMISSION_DEPENDENCY_MISSING');
  return { selected, deletePermissionIds: [idOf(viewPermission[0]), idOf(deletePermission[0])] };
}

function selectHierarchy(candidates) {
  if (!hierarchySelection) return candidates.length === 1 ? candidates[0] : null;
  if (!/^[1-9]\d*:[1-9]\d*:[1-9]\d*$/.test(hierarchySelection)) throw new Error('ACADEMIC_SELECTION_FORMAT_REJECTED');
  const [classId, sectionId, feeId] = hierarchySelection.split(':').map(Number);
  if (![classId, sectionId, feeId].every(Number.isSafeInteger)) throw new Error('ACADEMIC_SELECTION_FORMAT_REJECTED');
  const matches = candidates.filter(item => Number(item.classroom.id) === classId
    && Number(item.section.id) === sectionId && Number(item.fee.id) === feeId);
  if (matches.length !== 1) throw new Error('ACADEMIC_SELECTION_OWNERSHIP_REJECTED');
  return matches[0];
}

async function checkPrerequisites(admin, superAdmin) {
  let failed = false;
  const report = (name, ok, reason) => {
    console.log(`V92_PREREQUISITE|name=${name}|status=${ok ? 'PASS' : 'FAIL'}|reason=${reason}|fixture_writes=none|secrets=not_printed`);
    if (!ok) failed = true;
  };
  const read = async (context, endpoint) => {
    try { return await list(context, endpoint); } catch { failed = true; return null; }
  };
  const years = await read(admin, '/academic-years');
  const active = years?.filter(year => year.isActive === true) ?? [];
  const current = active.filter(year => year.isCurrent === true);
  const year = current.length === 1 ? current[0] : active.length === 1 ? active[0] : null;
  report('TENANT_A_ACADEMIC_YEAR', !!year, years === null ? 'API_UNAVAILABLE' : active.length === 0 ? 'NO_ACTIVE_YEAR' : year ? (current.length === 1 ? 'UNIQUE_CURRENT_ACTIVE' : 'UNIQUE_ACTIVE') : 'SELECTION_REQUIRED');
  const classes = await read(admin, '/classes');
  const ownedClasses = classes?.filter(item => year && Number(item.academicYearId) === Number(year.id)) ?? [];
  report('TENANT_A_CLASS', ownedClasses.length > 0, classes === null ? 'API_UNAVAILABLE' : ownedClasses.length ? 'OWNED_YEAR_MATCH' : 'NONE_FOR_SELECTED_YEAR');
  let sectionCount = 0;
  const sectionsByClass = new Map();
  for (const classroom of ownedClasses) {
    const sections = await read(admin, `/sections?classId=${encodeURIComponent(classroom.id)}`);
    const related = sections?.filter(item => Number(item.classId) === Number(classroom.id)) ?? [];
    sectionsByClass.set(Number(classroom.id), related);
    sectionCount += related.length;
  }
  report('TENANT_A_SECTION', sectionCount > 0, sectionCount ? 'PARENT_MATCH' : 'NONE_FOR_OWNED_CLASSES');
  const fees = year ? await read(admin, `/fee-structures?academicYearId=${encodeURIComponent(year.id)}`) : null;
  const eligibleFees = fees?.filter(item => ownedClasses.some(c => Number(c.id) === Number(item.classId))
    && Number(item.academicYearId) === Number(year.id) && item.isActive === true && Number(item.feeAmount) > 100) ?? [];
  report('TENANT_A_FEE_STRUCTURE', eligibleFees.length > 0, fees === null ? 'NOT_VERIFIED' : eligibleFees.length ? 'ACTIVE_CLASS_YEAR_MATCH' : 'NO_ELIGIBLE_STRUCTURE');
  const candidates = eligibleFees.flatMap(fee => {
    const classroom = ownedClasses.find(item => Number(item.id) === Number(fee.classId));
    return (sectionsByClass.get(Number(fee.classId)) ?? []).map(section => ({ year, classroom, section, fee }));
  });
  for (const candidate of candidates) {
    console.log(`V92_ACADEMIC_CANDIDATE|year_id=${Number(candidate.year.id)}|class_id=${Number(candidate.classroom.id)}|section_id=${Number(candidate.section.id)}|fee_structure_id=${Number(candidate.fee.id)}|tenant_relationship=VERIFIED|fixture_writes=none`);
  }
  let selected = null;
  try { selected = selectHierarchy(candidates); } catch { /* Report a sanitized selection failure below. */ }
  report('TENANT_A_UNIQUE_HIERARCHY', !!selected,
    candidates.length === 0 ? 'NO_ELIGIBLE_HIERARCHY' : selected ? 'EXPLICIT_OR_UNIQUE_OWNED_HIERARCHY' : 'SELECTION_REQUIRED');
  const permissions = await read(admin, '/permissions');
  report('TEACHER_DELETE_PERMISSION', permissions?.filter(p => p.code === 'STUDENT_DELETE').length === 1
    && permissions?.filter(p => p.code === 'STUDENT_VIEW_NAME').length === 1,
    permissions === null ? 'API_UNAVAILABLE' : 'CARDINALITY_CHECKED');
  const teachers = await read(admin, '/teachers');
  const teacherRoles = await read(admin, '/teacher-roles');
  const teacherAssignments = await read(admin, '/teacher-role-assignments');
  report('TEACHER_PROVISIONING', teachers !== null && teacherRoles !== null && teacherAssignments !== null,
    teachers !== null && teacherRoles !== null && teacherAssignments !== null ? 'READ_ACCESS_VERIFIED_WRITE_NOT_ATTEMPTED' : 'API_UNAVAILABLE');
  const admins = await read(superAdmin, '/admins');
  report('ADMIN_B_PROVISIONING', admins !== null, admins === null ? 'SUPERADMIN_LIST_UNAVAILABLE' : 'SUPERADMIN_LIST_ACCESS_VERIFIED_WRITE_NOT_ATTEMPTED');
  const availability = await call(admin, 'GET', '/students/creation-availability', undefined, [200], 'STUDENT_AVAILABILITY_FAILED').catch(() => null);
  const available = dataOf(availability)?.available === true;
  report('STUDENT_CREATION_AND_IMPORT', available, availability === null ? 'API_UNAVAILABLE' : available ? 'PROVISIONING_AVAILABLE_WRITE_NOT_ATTEMPTED' : 'PROVISIONING_UNAVAILABLE');
  const studentFees = await read(admin, '/student-fees');
  report('AUTOMATIC_FEE_ASSIGNMENT_LOOKUP', studentFees !== null, studentFees === null ? 'API_UNAVAILABLE' : 'READ_ENDPOINT_AVAILABLE_WRITE_NOT_ATTEMPTED');
  const feeId = studentFees?.find(item => Number.isSafeInteger(Number(item.id)) && Number(item.id) > 0)?.id;
  const paymentRows = feeId ? await read(admin, `/fee-payments/student-fee/${feeId}`) : null;
  const receiptRows = feeId ? await read(admin, `/student-fees/${feeId}/receipts`) : null;
  report('PAYMENT_AND_RECEIPT_CONTRACT', paymentRows !== null && receiptRows !== null,
    feeId ? 'READ_ENDPOINTS_CHECKED_WRITE_NOT_ATTEMPTED' : 'NO_FEE_ASSIGNMENT_FOR_READ_CHECK');
  report('API_BASE_URL', apiBase === 'http://127.0.0.1:8081/api/v1', 'ISOLATED_API_V1');
  if (failed) throw new Error('PREREQUISITES_REJECTED');
}

async function createTeacher(admin, runId, slug, password) {
  const email = `v92-${runId}-${slug.toLowerCase().replaceAll('_', '-')}@example.invalid`;
  const data = await call(admin, 'POST', '/teachers', {
    firstName: `V92${slug.replaceAll('_', '')}`,
    lastName: runId,
    email,
    password,
  }, [201], 'TEACHER_FIXTURE_CREATE_FAILED');
  return { id: idOf(data), email };
}

async function createRole(admin, runId, name, permissionIds) {
  const data = await call(admin, 'POST', '/teacher-roles', {
    name: `V92 ${name} ${runId}`,
    description: `Disposable V92 acceptance role ${runId}`,
    permissionIds,
  }, [201], 'TEACHER_ROLE_CREATE_FAILED');
  return idOf(data);
}

async function assignTeacher(admin, teacherId, roleId, academic) {
  await call(admin, 'POST', '/teacher-role-assignments', {
    teacherId,
    teacherRoleId: roleId,
    scopes: [{ academicYearId: academic.yearId, scopeType: 'CLASS_SCOPE', classId: academic.classId, sectionId: academic.sectionId }],
  }, [201], 'TEACHER_SCOPE_ASSIGNMENT_FAILED');
}

async function createTenantBAcademics(admin, runId) {
  const yearName = `V92 Acceptance ${runId}`;
  const yearPayload = await call(admin, 'POST', '/academic-years', {
    name: yearName,
    startDate: '2026-01-01',
    endDate: '2027-12-31',
  }, [201], 'TENANT_B_ACADEMIC_YEAR_CREATE_FAILED');
  const yearId = idOf(yearPayload);
  const classPayload = await call(admin, 'POST', '/classes', {
    academicYearId: yearId,
    name: `V92 Class ${runId}`,
  }, [201], 'TENANT_B_CLASS_CREATE_FAILED');
  const classId = idOf(classPayload);
  const sectionPayload = await call(admin, 'POST', '/sections', {
    classId,
    name: 'V92A',
  }, [201], 'TENANT_B_SECTION_CREATE_FAILED');
  const sectionId = idOf(sectionPayload);
  const feePayload = await call(admin, 'POST', '/fee-structures', {
    academicYearId: yearId,
    classId,
    feeAmount: 1000,
  }, [201], 'TENANT_B_FEE_STRUCTURE_CREATE_FAILED');
  const feeStructureId = idOf(feePayload);
  return { yearId, yearName, classId, className: `V92 Class ${runId}`, sectionId, sectionName: 'V92A', feeStructureId, feeAmount: 1000 };
}

async function createFinancialStudent(admin, academic, runId, slug, paymentAmount, paymentType, deactivate) {
  const student = await createStudent(admin, academic, runId, slug);
  // POST /students creates the enrollment and fee assignment in the same application flow.
  const studentFeeId = await findAutomaticFeeAssignment(admin, student.id);
  let paymentId = null;
  let receiptId = null;
  if (paymentAmount !== null) {
    paymentId = await createPayment(admin, studentFeeId, paymentAmount, paymentType, runId);
    receiptId = await getReceipt(admin, studentFeeId);
  }
  if (deactivate) await setInactive(admin, student.id);
  return { ...student, studentFeeId, paymentId, receiptId };
}

async function main() {
  const option = process.argv[2];
  const validateOnly = option === '--validate-inputs-only';
  const authenticateOnly = option === '--authenticate-operators-only';
  const prerequisitesOnly = option === '--check-prerequisites-only';
  if (process.argv.length > 3 || (process.argv.length === 3 && !validateOnly && !authenticateOnly && !prerequisitesOnly)) {
    throw new Error('ARGUMENTS_REJECTED');
  }
  validateInputContract(validateOnly);
  if (!/^cms_qa_restore_app_[a-z0-9_]{6,24}$/.test(targetDatabase)) throw new Error('TARGET_REJECTED');
  if (apiBase !== 'http://127.0.0.1:8081/api/v1') throw new Error('API_TARGET_REJECTED');
  if (validateOnly) {
    console.log('V92_FIXTURE_INPUTS|PASS|variables=7|auth=not_started|fixture_writes=none|secrets=not_printed');
    return;
  }

  if (authenticateOnly) {
    await authenticateOperatorsOnly();
    return;
  }

  const { admin: adminA, superAdmin } = await authenticateOperatorsForFixtures();
  let adminB = null;
  let prerequisitesSucceeded = false;
  try {
  if (prerequisitesOnly) {
    stage = 'VERIFY_ALL_PREREQUISITES';
    await checkPrerequisites(adminA, superAdmin);
    prerequisitesSucceeded = true;
  } else {
  stage = 'VERIFY_ALL_PREREQUISITES';
  await checkPrerequisites(adminA, superAdmin);

  stage = 'VERIFY_TENANT_A_PREREQUISITES';
  const { selected, deletePermissionIds } = await discoverTenantA(adminA);
  const academicA = {
    yearId: Number(selected.year.id), yearName: selected.year.name,
    classId: Number(selected.classroom.id), className: selected.classroom.name,
    sectionId: Number(selected.section.id), sectionName: selected.section.name,
  };
  const feeStructureAId = Number(selected.fee.id);
  const feeAmountA = Number(selected.fee.feeAmount);
  if (!Number.isFinite(feeAmountA) || feeAmountA <= 100) throw new Error('TENANT_A_FEE_AMOUNT_REJECTED');

  stage = 'GENERATE_SECURE_TEST_CREDENTIALS';
  const runId = uniqueRunId();
  const secrets = {
    adminB: newPassword(),
    authorizedTeacher: newPassword(),
    restrictedTeacher: newPassword(),
  };
  const credentialAccounts = {
    adminB: `v92-${runId}-admin-b`,
    authorizedTeacher: `v92-${runId}-teacher-authorized`,
    restrictedTeacher: `v92-${runId}-teacher-restricted`,
  };
  for (const [key, password] of Object.entries(secrets)) storePassword(credentialAccounts[key], password);

  stage = 'CREATE_TENANT_B_ADMIN';
  const adminBEmail = `v92-${runId}-admin-b@example.invalid`;
  const adminBPayload = await call(superAdmin, 'POST', '/admins', {
    email: adminBEmail,
    password: secrets.adminB,
    organizationName: `V92 Acceptance Tenant ${runId}`,
  }, [201], 'TENANT_B_ADMIN_CREATE_FAILED');
  const adminBId = idOf(adminBPayload);
  adminB = await login(adminBEmail, secrets.adminB, 'ADMIN');

  stage = 'CREATE_TENANT_B_ACADEMICS';
  const academicB = await createTenantBAcademics(adminB, runId);

  stage = 'CREATE_TEACHERS_AND_SCOPES';
  const authorizedTeacher = await createTeacher(adminA, runId, 'TEACHER_AUTH', secrets.authorizedTeacher);
  const restrictedTeacher = await createTeacher(adminA, runId, 'TEACHER_RESTRICTED', secrets.restrictedTeacher);
  const authorizedRoleId = await createRole(adminA, runId, 'authorized-delete', deletePermissionIds);
  const restrictedRoleId = await createRole(adminA, runId, 'restricted', []);
  await assignTeacher(adminA, authorizedTeacher.id, authorizedRoleId, academicA);
  await assignTeacher(adminA, restrictedTeacher.id, restrictedRoleId, academicA);

  stage = 'CREATE_TENANT_A_STUDENTS_AND_FINANCIAL_STATES';
  const paid = await createFinancialStudent(adminA, academicA, runId, 'PAID', feeAmountA, 'FULL_PAYMENT', true);
  const partial = await createFinancialStudent(adminA, academicA, runId, 'PARTIAL', 100, 'INSTALLMENT', true);
  const unpaid = await createFinancialStudent(adminA, academicA, runId, 'UNPAID', null, null, true);
  const race = await createFinancialStudent(adminA, academicA, runId, 'RACE', null, null, false);
  const deleteNoHistory = await createStudent(adminA, academicA, runId, 'DELETE_NO_HISTORY');
  await setInactive(adminA, deleteNoHistory.id);
  const bulkNoHistory = await createStudent(adminA, academicA, runId, 'BULK_NO_HISTORY');
  await setInactive(adminA, bulkNoHistory.id);
  const inactiveNoHistory = await createStudent(adminA, academicA, runId, 'INACTIVE_NO_HISTORY');
  await setInactive(adminA, inactiveNoHistory.id);
  const activeNoHistory = await createStudent(adminA, academicA, runId, 'ACTIVE_NO_HISTORY');

  stage = 'CREATE_TENANT_B_FINANCIAL_FIXTURE';
  const crossTenant = await createFinancialStudent(adminB, academicB, runId, 'CROSS_TENANT', 1000, 'FULL_PAYMENT', true);

  stage = 'VERIFY_FIXTURE_RELATIONSHIPS';
  const paidReceipts = await list(adminA, `/student-fees/${paid.studentFeeId}/receipts`);
  const paidPayments = await list(adminA, `/fee-payments/student-fee/${paid.studentFeeId}`);
  const partialPayments = await list(adminA, `/fee-payments/student-fee/${partial.studentFeeId}`);
  const unpaidPayments = await list(adminA, `/fee-payments/student-fee/${unpaid.studentFeeId}`);
  const paidFee = dataOf(await call(adminA, 'GET', `/student-fees/${paid.studentFeeId}`, undefined, [200], 'PAID_FIXTURE_LOOKUP_FAILED'));
  const partialFee = dataOf(await call(adminA, 'GET', `/student-fees/${partial.studentFeeId}`, undefined, [200], 'PARTIAL_FIXTURE_LOOKUP_FAILED'));
  const unpaidFee = dataOf(await call(adminA, 'GET', `/student-fees/${unpaid.studentFeeId}`, undefined, [200], 'UNPAID_FIXTURE_LOOKUP_FAILED'));
  if (paidReceipts.length !== 1 || paidPayments.length !== 1 || partialPayments.length !== 1 || unpaidPayments.length !== 0
      || paidFee?.status !== 'PAID' || partialFee?.status !== 'REMAINING' || unpaidFee?.status !== 'UNPAID') {
    throw new Error('TENANT_A_FINANCIAL_FIXTURE_STATE_REJECTED');
  }

  stage = 'WRITE_PROTECTED_FIXTURE_MANIFEST';
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 });
  const manifestPath = path.join(stateDirectory, `v92-app-acceptance-fixtures-${runId}.json`);
  const fixture = {
    format: 'campusedge-v92-authenticated-acceptance-fixtures-v1',
    database: targetDatabase,
    runId,
    createdAt: new Date().toISOString(),
    accounts: {
      adminAEmail,
      adminBEmail,
      authorizedTeacherEmail: authorizedTeacher.email,
      restrictedTeacherEmail: restrictedTeacher.email,
      credentialAccounts,
    },
    tenantA: { academic: academicA, feeStructureId: feeStructureAId, feeAmount: feeAmountA },
    tenantB: { adminId: adminBId, academic: academicB },
    students: {
      paid,
      partial,
      unpaid,
      race,
      deleteNoHistory,
      bulkNoHistory,
      inactiveNoHistory,
      activeNoHistory,
      crossTenant,
    },
  };
  const file = await open(manifestPath, 'wx', 0o600);
  try { await file.writeFile(`${JSON.stringify(fixture, null, 2)}\n`, 'utf8'); } finally { await file.close(); }
  console.log(`V92_APP_ACCEPTANCE_FIXTURES|STAGED|database=${targetDatabase}|students=9|admins=2|teachers=2|tenant_relationships=verified|credentials=keychain|manifest=${path.basename(manifestPath)}|secrets=not_printed`);
  }
  } finally {
    const cleanup = await Promise.allSettled([
      closeOperator(adminB, 'ADMIN'),
      closeOperator(superAdmin, 'SUPER_ADMIN'),
      closeOperator(adminA, 'ADMIN'),
    ]);
    if (cleanup.some(result => result.status === 'rejected')) {
      sessionCleanupStatus = 'unverified';
      console.error('V92_SESSION_CLEANUP|FAIL|auth_session_state=possible|secrets=not_printed');
      throw new Error('OPERATOR_SESSION_CLEANUP_FAILED');
    }
    sessionCleanupStatus = 'revoked';
  }
  if (prerequisitesSucceeded) console.log('V92_PREREQUISITES|PASS|fixture_writes=none|authentication_sessions=revoked|secrets=not_printed');
}

main().catch(error => {
  const safe = String(error?.message ?? 'FIXTURE_PREPARATION_FAILED').split('|')[0].replace(/[^A-Z0-9_]/gi, '_').toUpperCase();
  const noFixtureWritesYet = stage === 'INPUT_GUARD'
    || stage === 'AUTHENTICATE_ADMIN'
    || stage === 'AUTHENTICATE_SUPERADMIN'
    || stage === 'VERIFY_TENANT_A_PREREQUISITES'
    || stage === 'VERIFY_ALL_PREREQUISITES';
  const sessionState = sessionCleanupStatus === 'not_assessed'
    ? (stage === 'INPUT_GUARD' ? 'not_possible' : 'possible')
    : sessionCleanupStatus;
  console.error(`V92_APP_ACCEPTANCE_FIXTURES|FAIL|stage=${stage}|reason=${safe}|database=${targetDatabase ?? 'unknown'}|partial_fixture_state=${noFixtureWritesYet ? 'not_possible' : 'possible'}|auth_session_state=${sessionState}|secrets=not_printed`);
  process.exitCode = 1;
});
