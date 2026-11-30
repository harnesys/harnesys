import { ForbiddenException } from '@harnesys/brix';
import { ContentNotFoundException } from '../../../domain/content/content.error.ts';
import { SftpError } from '../../../domain/host/sftp.port.ts';
import { SourcePathInvalidException } from '../../../domain/source/source.error.ts';

export function isMissingSftpEntry(error: unknown): boolean {
  return error instanceof SftpError && error.code === 'SFTP_NO_SUCH_FILE';
}

export function mapSftpContentError(error: unknown, path: string): unknown {
  if (!(error instanceof SftpError)) {
    return error;
  }
  switch (error.code) {
    case 'SFTP_NO_SUCH_FILE':
    case 'SFTP_EOF':
      return new ContentNotFoundException(path);
    case 'SFTP_PERMISSION_DENIED':
      return new ForbiddenException(`Permission denied: ${path}`, { path });
    case 'SFTP_FAILURE':
      return new SourcePathInvalidException(error.message);
    default:
      return error;
  }
}
