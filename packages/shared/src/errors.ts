/**
 * Consistent API error envelope (SRS 6.2): machine-readable code + safe message.
 * Never put stack traces, SQL or internal identifiers in `message`.
 */
export const ERROR_CODES = [
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "INVALID_CREDENTIALS",
  "TOKEN_EXPIRED",
  "TOKEN_REVOKED",
  "FORBIDDEN",
  "PASSWORD_CHANGE_REQUIRED",
  "TENANT_REQUIRED",
  "SCHOOL_REQUIRED",
  "MEMBERSHIP_INACTIVE",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    /** Field-level issues for VALIDATION_FAILED. */
    details?: { path: string; message: string }[];
    /** Correlates with server logs/traces (NFR-017). */
    correlationId: string;
  };
}
