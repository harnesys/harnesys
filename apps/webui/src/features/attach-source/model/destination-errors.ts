interface ErrorCodeCarrier {
  errorCode?: unknown;
  body?: unknown;
}

export function destinationErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const carrier = error as ErrorCodeCarrier;
  if (typeof carrier.errorCode === 'string') {
    return carrier.errorCode;
  }
  if (carrier.body && typeof carrier.body === 'object' && 'errorCode' in carrier.body) {
    const code = (carrier.body as { errorCode?: unknown }).errorCode;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

export function describeDestinationError(error: unknown): string {
  const code = destinationErrorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  if (code === 'SOURCE_PATH_TAKEN') {
    return `Path is already used by another source: ${message}`;
  }
  if (code === 'SOURCE_PATH_OVERLAP') {
    return `Path overlaps another source or worktree: ${message}`;
  }
  if (code === 'SOURCE_PATH_MISSING' || code === 'ENOENT') {
    return `Parent folder does not exist: ${message}`;
  }
  return message;
}
