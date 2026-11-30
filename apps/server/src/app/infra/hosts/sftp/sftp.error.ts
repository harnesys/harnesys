import { SftpError, type SftpErrorCode } from '../../../domain/host/sftp.port.ts';
import { SFTP_STATUS } from './sftp-attrs.ts';

export class SftpStatusException extends SftpError {
  constructor(
    readonly sftpStatus: number,
    code: SftpErrorCode,
    message: string,
  ) {
    super(code, message, { status: sftpStatus });
    this.name = 'SftpStatusException';
  }
}

export class SftpUnavailableError extends Error {
  readonly code = 'SFTP_UNAVAILABLE' as const;

  constructor(message: string) {
    super(message);
    this.name = 'SftpUnavailableError';
  }
}

export function sftpStatusError(status: number, message: string): Error {
  const detail = message.length > 0 ? message : `SFTP status ${status}`;
  switch (status) {
    case SFTP_STATUS.NO_CONNECTION:
    case SFTP_STATUS.CONNECTION_LOST:
      return new SftpUnavailableError(detail);
    case SFTP_STATUS.EOF:
      return new SftpStatusException(status, 'SFTP_EOF', detail);
    case SFTP_STATUS.NO_SUCH_FILE:
      return new SftpStatusException(status, 'SFTP_NO_SUCH_FILE', detail);
    case SFTP_STATUS.PERMISSION_DENIED:
      return new SftpStatusException(status, 'SFTP_PERMISSION_DENIED', detail);
    default:
      return new SftpStatusException(status, 'SFTP_FAILURE', detail);
  }
}

export function isStatusError(error: unknown, status: number): boolean {
  return error instanceof SftpStatusException && error.sftpStatus === status;
}

export function isNoSuchFileError(error: unknown): boolean {
  return isStatusError(error, SFTP_STATUS.NO_SUCH_FILE);
}

export function isEofError(error: unknown): boolean {
  return error instanceof SftpStatusException && error.code === 'SFTP_EOF';
}
