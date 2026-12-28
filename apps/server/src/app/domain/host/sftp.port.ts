import { DomainException } from '@harnesys/brix';

export type SftpErrorCode =
  | 'SFTP_NO_SUCH_FILE'
  | 'SFTP_PERMISSION_DENIED'
  | 'SFTP_CONFLICT'
  | 'SFTP_FAILURE'
  | 'SFTP_EOF';

const SFTP_ERROR_HTTP_STATUS: Record<SftpErrorCode, number> = {
  SFTP_NO_SUCH_FILE: 404,
  SFTP_PERMISSION_DENIED: 403,
  SFTP_CONFLICT: 409,
  SFTP_EOF: 502,
  SFTP_FAILURE: 502,
};

export class SftpError extends DomainException {
  constructor(
    readonly code: SftpErrorCode,
    message: string,
    details?: unknown,
    status: number = SFTP_ERROR_HTTP_STATUS[code] ?? 502,
  ) {
    super(code, message, details, status);
  }
}

export type SftpEntryKind = 'file' | 'directory' | 'symlink' | 'other';

export interface SftpEntry {
  name: string;
  path: string;
  kind: SftpEntryKind;
  size: number;
  mtimeMs: number;
  mode: number;
}

export interface SftpWriteOptions {
  mode?: number;
}

export interface SftpSession {
  stat(remotePath: string): Promise<SftpEntry>;
  lstat(remotePath: string): Promise<SftpEntry>;
  readdir(remotePath: string): Promise<SftpEntry[]>;
  readFile(remotePath: string): Promise<Uint8Array>;
  writeFile(remotePath: string, data: Uint8Array, options?: SftpWriteOptions): Promise<void>;
  mkdir(remotePath: string, recursive?: boolean): Promise<void>;
  rmdir(remotePath: string): Promise<void>;
  remove(remotePath: string): Promise<void>;
  rename(fromPath: string, toPath: string): Promise<void>;
  symlink(targetPath: string, linkPath: string): Promise<void>;
  readlink(remotePath: string): Promise<string>;
  realpath(remotePath: string): Promise<string>;
  close(): Promise<void>;
}

export abstract class SftpPort {
  abstract open(orgId: string, connectionId: string): Promise<SftpSession>;
}
