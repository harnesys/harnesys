import type { SshErrorCode } from '@harnesys/contracts';
import { SshErrorCodeSchema } from '@harnesys/contracts';
import { ApiError } from '@/shared/api/client';

export function sshErrorCodeOf(error: unknown): SshErrorCode | null {
  if (!(error instanceof ApiError) || typeof error.body !== 'object' || error.body === null) {
    return null;
  }
  const raw = (error.body as { errorCode?: unknown }).errorCode;
  const parsed = SshErrorCodeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
