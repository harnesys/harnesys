export type RunActionErrorKind = 'forbidden' | 'not_found' | 'conflict' | 'validation' | 'other';

export interface RunActionErrorInfo {
  kind: RunActionErrorKind;
  status: number | null;
  title: string;
  description: string;
}

function errorRecord(error: unknown): Record<string, unknown> | null {
  return error !== null && typeof error === 'object' ? (error as Record<string, unknown>) : null;
}

function readErrorStatus(error: unknown): number | null {
  const record = errorRecord(error);
  if (record === null) {
    return null;
  }
  const status = record.status;
  return typeof status === 'number' && Number.isInteger(status) ? status : null;
}

function readErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  const record = errorRecord(error);
  if (record === null) {
    return 'Request failed';
  }
  if (typeof record.message === 'string' && record.message.trim().length > 0) {
    return record.message;
  }
  if (typeof record.error === 'string' && record.error.trim().length > 0) {
    return record.error;
  }
  return 'Request failed';
}

export function classifyRunActionError(
  error: unknown,
  fallbackTitle = 'Action failed',
): RunActionErrorInfo {
  const status = readErrorStatus(error);
  const message = readErrorMessage(error);
  if (status === 403) {
    return {
      kind: 'forbidden',
      status,
      title: 'Not allowed',
      description:
        message.length > 0 && message !== 'Forbidden'
          ? message
          : 'You do not have permission to perform this action.',
    };
  }
  if (status === 404) {
    return {
      kind: 'not_found',
      status,
      title: 'Not found',
      description:
        message.length > 0 && message !== 'Not Found'
          ? message
          : 'The workflow run no longer exists.',
    };
  }
  if (status === 409) {
    return {
      kind: 'conflict',
      status,
      title: 'Conflict',
      description: message.length > 0 ? message : 'The run changed. Refresh and try again.',
    };
  }
  if (status === 400 || status === 422) {
    return { kind: 'validation', status, title: 'Invalid request', description: message };
  }
  return { kind: 'other', status, title: fallbackTitle, description: message };
}

export function errorStatusOf(error: unknown): number | null {
  return readErrorStatus(error);
}

export function isForbiddenError(error: unknown): boolean {
  return readErrorStatus(error) === 403;
}

export function isNotFoundError(error: unknown): boolean {
  return readErrorStatus(error) === 404;
}
