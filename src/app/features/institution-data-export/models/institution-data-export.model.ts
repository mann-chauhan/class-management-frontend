export const INSTITUTION_DATA_EXPORT_FORMATS = ['JSON', 'EXCEL', 'CSV', 'PDF'] as const;
export const INSTITUTION_DATA_EXPORT_POLLING_INTERVAL_MS = 30_000;

export type InstitutionDataExportFormat = typeof INSTITUTION_DATA_EXPORT_FORMATS[number];
export type InstitutionDataExportMediaPolicy = 'STRICT_COMPLETE' | 'ALLOW_MISSING_HISTORICAL_MEDIA';

export type InstitutionDataExportStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'PROCESSING'
  | 'READY'
  | 'REJECTED'
  | 'CANCELLED'
  | 'FAILED'
  | 'EXPIRED'
  | string;

export interface InstitutionDataExportArtifact {
  format: InstitutionDataExportFormat;
  sizeBytes: number | null;
  expiresAt: string | null;
}

export interface InstitutionDataExportRequest {
  id: number;
  institutionId: number;
  institutionName: string;
  requestedByEmail: string;
  reason: string;
  status: InstitutionDataExportStatus;
  requestedAt: string;
  updatedAt: string;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  decisionReason: string | null;
  cancelledByEmail: string | null;
  cancelledAt: string | null;
  archiveFileName: string | null;
  archiveSizeBytes: number | null;
  expiresAt: string | null;
  archiveMode: 'LEGACY_COMBINED' | 'SEPARATE_FORMATS' | string;
  selectedFormats: InstitutionDataExportFormat[];
  artifacts?: InstitutionDataExportArtifact[];
  requestedMediaPolicy?: InstitutionDataExportMediaPolicy;
  approvedMediaPolicy?: InstitutionDataExportMediaPolicy | null;
  missingHistoricalMediaAcknowledged?: boolean;
  mediaCompletenessStatus?: 'NOT_GENERATED' | 'COMPLETE' | 'INCOMPLETE';
  missingHistoricalMediaCount?: number;
}

export interface InstitutionDataExportAuditEvent {
  id: number;
  actorEmail: string | null;
  actorRole: string;
  eventType: string;
  fromStatus: InstitutionDataExportStatus | null;
  toStatus: InstitutionDataExportStatus | null;
  reason: string | null;
  createdAt: string;
}

export interface InstitutionDataExportPage<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
}

export interface InstitutionDataExportApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  errors?: unknown;
}

export interface InstitutionDataExportSummary {
  counts: Partial<Record<InstitutionDataExportStatus, number>>;
}

export interface InstitutionDataExportCapabilities {
  formatSelectionEnabled: boolean;
  generationEnabled: boolean;
  retentionSeconds?: number;
}

export interface InstitutionDataExportNotification {
  id: number;
  requestId: number;
  status: InstitutionDataExportStatus;
  message: string;
  createdAt: string;
  readAt: string | null;
}

export interface InstitutionDataExportNotificationPage {
  content: InstitutionDataExportNotification[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
  unreadCount: number;
}

export interface CreateInstitutionDataExportRequest {
  reason: string;
  formats?: InstitutionDataExportFormat[];
  mediaPolicy?: InstitutionDataExportMediaPolicy;
  acknowledgeMissingHistoricalMedia?: boolean;
}
