export type StudentLoginMethod = 'PASSWORD' | 'PIN';

export type StudentAccessCredentialStatus =
  | 'NOT_PROVISIONED'
  | 'ACTIVE'
  | 'REVOKED'
  | 'LEGACY_REQUIRES_REPROVISIONING'
  | 'INELIGIBLE';

export type AdminLoginAccessOperation =
  | 'SECRET_CODE_REVEAL'
  | 'SECRET_CODE_REGENERATE'
  | 'CONVERT_TO_QUICK_ACCESS';

export interface LoginAccessStatusResponse {
  studentId: number;
  loginMethod: StudentLoginMethod;
  quickAccessFeatureEnabled: boolean;
  eligible: boolean;
  credentialStatus: StudentAccessCredentialStatus | null;
  credentialVersion: number | null;
  createdAt: string | null;
  updatedAt: string | null;
  revokedAt: string | null;
}

export interface AdminLoginAccessReauthenticationRequest {
  password: string;
  operation: AdminLoginAccessOperation;
}

export interface AdminLoginAccessReauthenticationResponse {
  proof: string;
  expiresAt: string;
}

export interface StudentSecretCodeResponse {
  secretCode: string;
}

export interface StudentLoginAccessApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  errors?: string[] | null;
  code?: string | null;
}
