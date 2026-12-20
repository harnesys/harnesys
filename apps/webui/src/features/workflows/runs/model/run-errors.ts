export type RunActionErrorKind =
  | 'forbidden'
  | 'policy_denied'
  | 'not_found'
  | 'conflict'
  | 'confirmation_required'
  | 'validation'
  | 'other';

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

export function errorCodeOf(error: unknown): string | null {
  const record = errorRecord(error);
  if (record === null) {
    return null;
  }
  if (typeof record.errorCode === 'string' && record.errorCode.length > 0) {
    return record.errorCode;
  }
  const body = record.body;
  if (body !== null && typeof body === 'object') {
    const code = (body as Record<string, unknown>).errorCode;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
  }
  return null;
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
  const code = errorCodeOf(error);
  const message = readErrorMessage(error);
  if (status === 403 && code === 'policy_denied') {
    return {
      kind: 'policy_denied',
      status,
      title: 'Policy denied',
      description:
        message.length > 0 && message !== 'Forbidden'
          ? message
          : 'Workflow policies do not allow this action.',
    };
  }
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
  if (status === 409 && code === 'confirmation_required') {
    return {
      kind: 'confirmation_required',
      status,
      title: 'Confirmation required',
      description:
        message.length > 0
          ? message
          : 'This action requires explicit confirmation before it can run.',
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

export function isPolicyDeniedError(error: unknown): boolean {
  return readErrorStatus(error) === 403 && errorCodeOf(error) === 'policy_denied';
}

export function isConfirmationRequiredError(error: unknown): boolean {
  return readErrorStatus(error) === 409 && errorCodeOf(error) === 'confirmation_required';
}
