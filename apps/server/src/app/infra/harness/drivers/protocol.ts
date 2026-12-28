import type { HarnessPermissionReply } from '../driver.ts';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function containsControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (isRecord(error) && typeof error.message === 'string') {
    return error.message;
  }
  return String(error);
}

export function redactSecrets(text: string): string {
  return text
    .replace(/\b(sk-[A-Za-z0-9_-]{6,})/g, 'sk-***')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1***')
    .replace(
      /\b((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*)([^\s,;]+)/gi,
      '$1***',
    )
    .slice(-4096);
}

export function redactedTail(text: string, limit = 600): string {
  const redacted = redactSecrets(text).trim();
  return redacted.length > limit ? redacted.slice(-limit) : redacted;
}

export function resumeReply(resume: {
  rejected?: boolean;
  note?: string;
  payload?: unknown;
}): HarnessPermissionReply {
  const extra = {
    ...(resume.note === undefined ? {} : { note: resume.note }),
    ...(resume.payload === undefined ? {} : { payload: resume.payload }),
  };
  if (resume.rejected === true) {
    return { approved: false, ...extra };
  }
  const payload = resume.payload;
  if (typeof payload === 'boolean') {
    return { approved: payload, ...extra };
  }
  if (isRecord(payload)) {
    if (typeof payload.approved === 'boolean') {
      return { approved: payload.approved, ...extra };
    }
    if (typeof payload.decision === 'string') {
      const decision = payload.decision.toLowerCase();
      return {
        approved: decision !== 'reject' && decision !== 'deny' && decision !== 'denied',
        ...extra,
      };
    }
  }
  return { approved: true, ...extra };
}
