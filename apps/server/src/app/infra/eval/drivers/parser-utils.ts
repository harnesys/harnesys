import { type CliTextRedaction, sanitizeCliErrorText } from '../cli-text-redaction.ts';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function extractedMessage(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value;
  }
  if (isRecord(value) && typeof value.message === 'string' && value.message.trim().length > 0) {
    return value.message;
  }
  return undefined;
}

export function sanitizedMessage(
  value: unknown,
  redaction: CliTextRedaction = {},
): string | undefined {
  const raw = extractedMessage(value);
  if (raw === undefined) {
    return undefined;
  }
  const sanitized = sanitizeCliErrorText(raw, 300, redaction);
  return sanitized.length > 0 ? sanitized : undefined;
}
