export class SessionFailure extends Error {
  status: number;
  errorCode: string;
  retryAfterSec: number | null;

  constructor(
    status: number,
    errorCode: string,
    message: string,
    retryAfterSec: number | null = null,
  ) {
    super(message);
    this.name = 'SessionFailure';
    this.status = status;
    this.errorCode = errorCode;
    this.retryAfterSec = retryAfterSec;
  }
}

export async function readSessionJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function retryAfterOf(body: unknown): number | null {
  if (body === null || typeof body !== 'object') {
    return null;
  }
  const record = body as { retryAfterSec?: unknown; details?: { retryAfterSec?: unknown } };
  const direct = record.retryAfterSec;
  if (typeof direct === 'number') {
    return direct;
  }
  const nested = record.details?.retryAfterSec;
  return typeof nested === 'number' ? nested : null;
}

function errorCodeOf(body: unknown): string {
  if (body && typeof body === 'object' && 'errorCode' in body) {
    const value = (body as { errorCode?: unknown }).errorCode;
    if (typeof value === 'string' && value !== '') {
      return value;
    }
  }
  return 'SESSION_ERROR';
}

export async function toSessionFailure(response: Response): Promise<SessionFailure> {
  const body = await readSessionJson(response);
  let message = response.statusText || 'Session request failed';
  if (body && typeof body === 'object' && 'message' in body) {
    const value = (body as { message?: unknown }).message;
    if (typeof value === 'string' && value !== '') {
      message = value;
    }
  }
  return new SessionFailure(response.status, errorCodeOf(body), message, retryAfterOf(body));
}
