import { ApiError } from '@/shared/api/client';

export function feedErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return error.message || 'Your session expired. Sign in again to continue.';
    }
    if (error.status === 403) {
      return error.message || 'You do not have permission to do that.';
    }
    return error.message || fallback;
  }
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return fallback;
}
