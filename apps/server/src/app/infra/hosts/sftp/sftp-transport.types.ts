import type { SftpAttrs } from './sftp-attrs.ts';
import type { SftpResponse, SftpVersionResponse } from './sftp-codec.ts';

export interface SftpTransportOptions {
  controlPath: string;
  destination: string;
  port?: number;
  requestTimeoutMs?: number;
}

export interface SftpFileChannel {
  openHandle(remotePath: string, pflags: number, attrs?: SftpAttrs): Promise<Uint8Array>;
  closeHandle(handle: Uint8Array): Promise<void>;
  request(build: (id: number) => Uint8Array, context: string): Promise<SftpResponse>;
}

export interface PendingRequest {
  resolve: (response: SftpResponse) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  context: string;
}

export interface VersionWaiter {
  resolve: (response: SftpVersionResponse) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}
