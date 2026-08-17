import type { AuthTokenDetails } from './social/social.integrations.interface';

export function mergeReconnectedAuth(
  authenticated: AuthTokenDetails,
  reconnected: Omit<AuthTokenDetails, 'refreshToken' | 'expiresIn'>
): AuthTokenDetails {
  return {
    ...reconnected,
    refreshToken: authenticated.refreshToken,
    expiresIn: authenticated.expiresIn,
  };
}

export function nonEmptyRefreshTokenUpdate(refreshToken?: string | null) {
  return refreshToken ? { refreshToken } : {};
}

export type SanitizedProviderError = {
  code?: string | number;
  type?: string;
  message: string;
  status?: number;
  cause?: string;
};

const sensitiveLabelPattern =
  /((?:access|refresh|id)[_-]?token|client[_-]?secret|authorization|cookie|code[_-]?verifier)(\s*[:=]\s*["']?)[^\s,;"'}&]+/gi;
const sensitiveQueryPattern =
  /([?&](?:(?:access|refresh|id)[_-]?token|client[_-]?secret|authorization|code[_-]?verifier)=)[^&\s]+/gi;
const bearerPattern = /\bBearer\s+[^\s,;]+/gi;
const opaqueCredentialPattern = /\b[A-Za-z0-9._~+\/-]{40,}\b/g;

function sanitizeErrorText(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  return String(value)
    .slice(0, 2000)
    .replace(sensitiveLabelPattern, '$1$2[REDACTED]')
    .replace(sensitiveQueryPattern, '$1[REDACTED]')
    .replace(bearerPattern, 'Bearer [REDACTED]')
    .replace(opaqueCredentialPattern, '[REDACTED]');
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object'
    ? (value as Record<string, any>)
    : {};
}

export function sanitizeProviderError(error: unknown): SanitizedProviderError {
  const root = asRecord(error);
  const response = asRecord(root.response);
  const data = asRecord(response.data);
  const cause = asRecord(root.cause);
  const code = data.error_code ?? data.code ?? root.code;
  const type =
    data.error_type ??
    data.type ??
    (typeof data.error === 'string' ? data.error : undefined) ??
    root.name;
  const statusValue = response.status ?? root.status;
  const status = Number.isFinite(Number(statusValue))
    ? Number(statusValue)
    : undefined;

  return {
    ...(code !== undefined
      ? { code: sanitizeErrorText(code) || String(code) }
      : {}),
    ...(type !== undefined ? { type: sanitizeErrorText(type) } : {}),
    message:
      sanitizeErrorText(
        data.error_description ?? data.message ?? root.message
      ) || 'Unknown provider error',
    ...(status !== undefined ? { status } : {}),
    ...((data.error_subtype ?? cause.message) !== undefined
      ? { cause: sanitizeErrorText(data.error_subtype ?? cause.message) }
      : {}),
  };
}

export function logSanitizedProviderError(
  context: string,
  error: unknown
): SanitizedProviderError {
  const sanitized = sanitizeProviderError(error);
  console.error(context, sanitized);
  return sanitized;
}
