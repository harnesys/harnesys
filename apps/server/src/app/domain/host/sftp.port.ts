import { DomainException } from '@harnesys/brix';

export type SftpErrorCode =
  | 'SFTP_NO_SUCH_FILE'
  | 'SFTP_PERMISSION_DENIED'
  | 'SFTP_FAILURE'
  | 'SFTP_EOF';

export class SftpError extends DomainException {
  constructor(
    readonly code: SftpErrorCode,
    message: string,
    details?: unknown,
  ) {
    super(code, message, details);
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
