import { posix } from 'node:path';
import {
  type SftpEntry,
  SftpError,
  type SftpSession,
  type SftpWriteOptions,
} from '../../../domain/host/sftp.port.ts';
import { isEofError, isNoSuchFileError, isStatusError } from './sftp.error.ts';
import { fileKindFromMode, SFTP_STATUS, type SftpAttrs } from './sftp-attrs.ts';
import {
  encodeLstat,
  encodeMkdir,
  encodeOpendir,
  encodePosixRename,
  encodeReaddir,
  encodeReadlink,
  encodeRealpath,
  encodeRemove,
  encodeRename,
  encodeRmdir,
  encodeStat,
  encodeSymlink,
  expectAttrs,
  expectHandle,
  expectName,
  expectOkStatus,
  type SftpNameEntry,
  type SftpResponse,
} from './sftp-codec.ts';
import { readRemoteFile, writeRemoteFile } from './sftp-transfer.ts';
import { SftpTransport } from './sftp-transport.ts';
import type { SftpTransportOptions } from './sftp-transport.types.ts';

function entryOf(name: string, path: string, attrs: SftpAttrs): SftpEntry {
  return {
    name,
    path,
    kind: fileKindFromMode(attrs.permissions) ?? 'other',
    size: attrs.size ?? 0,
    mtimeMs: attrs.mtimeMs ?? 0,
    mode: attrs.permissions ?? 0,
  };
}

export class SftpClientSession extends SftpTransport implements SftpSession {
  constructor(options: SftpTransportOptions) {
    super(options);
  }

  async stat(remotePath: string): Promise<SftpEntry> {
    return await this.statEntry(remotePath, true);
  }

  async lstat(remotePath: string): Promise<SftpEntry> {
    return await this.statEntry(remotePath, false);
  }

  async readdir(remotePath: string): Promise<SftpEntry[]> {
    const openResponse = await this.request(
      (id) => encodeOpendir(id, remotePath),
      `opendir ${remotePath}`,
    );
    const handle = expectHandle(openResponse);
    const entries: SftpEntry[] = [];
    try {
      while (true) {
        let response: SftpResponse;
        try {
          response = await this.request((id) => encodeReaddir(id, handle), `readdir ${remotePath}`);
        } catch (error) {
          if (isEofError(error)) {
            break;
          }
          throw error;
        }
        const names = expectName(response);
        for (const item of names) {
          if (item.filename === '.' || item.filename === '..') {
            continue;
          }
          entries.push(await this.directoryEntry(remotePath, item));
        }
      }
    } finally {
      await this.closeHandleQuietly(handle);
    }
    return entries;
  }

  async readFile(remotePath: string): Promise<Uint8Array> {
    const entry = await this.stat(remotePath);
    if (entry.kind === 'directory') {
      throw new SftpError('SFTP_FAILURE', `Cannot read a directory over SFTP: ${remotePath}`);
    }
    return await readRemoteFile(this, remotePath, entry.size);
  }

  async writeFile(remotePath: string, data: Uint8Array, options?: SftpWriteOptions): Promise<void> {
    await writeRemoteFile(this, remotePath, data, options?.mode);
  }

  async mkdir(remotePath: string, recursive = false): Promise<void> {
    if (!recursive) {
      await this.mkdirOne(remotePath, false);
      return;
    }
    const normalized = posix.normalize(remotePath);
    if (normalized === '/' || normalized === '.' || normalized.length === 0) {
      return;
    }
    const absolute = normalized.startsWith('/');
    const segments = normalized.split('/').filter((segment) => segment.length > 0);
    let current = absolute ? '/' : '';
    for (const segment of segments) {
      if (current === '/') {
        current = `/${segment}`;
      } else if (current.length === 0) {
        current = segment;
      } else {
        current = `${current}/${segment}`;
      }
      const existing = await this.statOrNull(current);
      if (existing !== null) {
        if (existing.kind !== 'directory') {
          throw new SftpError('SFTP_FAILURE', `Path exists and is not a directory: ${current}`);
        }
        continue;
      }
      await this.mkdirOne(current, true);
    }
  }

  async rmdir(remotePath: string): Promise<void> {
    expectOkStatus(await this.request((id) => encodeRmdir(id, remotePath), `rmdir ${remotePath}`));
  }

  async remove(remotePath: string): Promise<void> {
    const entry = await this.lstat(remotePath);
    if (entry.kind === 'directory') {
      const children = await this.readdir(remotePath);
      for (const child of children) {
        await this.remove(child.path);
      }
      await this.rmdir(remotePath);
      return;
    }
    expectOkStatus(
      await this.request((id) => encodeRemove(id, remotePath), `remove ${remotePath}`),
    );
  }

  async rename(fromPath: string, toPath: string): Promise<void> {
    try {
      expectOkStatus(
        await this.request(
          (id) => encodePosixRename(id, fromPath, toPath),
          `rename ${fromPath} to ${toPath}`,
        ),
      );
      return;
    } catch (error) {
      if (!isStatusError(error, SFTP_STATUS.OP_UNSUPPORTED)) {
        throw error;
      }
    }
    expectOkStatus(
      await this.request(
        (id) => encodeRename(id, fromPath, toPath),
        `rename ${fromPath} to ${toPath}`,
      ),
    );
  }

  async symlink(targetPath: string, linkPath: string): Promise<void> {
    expectOkStatus(
      await this.request(
        (id) => encodeSymlink(id, targetPath, linkPath),
        `symlink ${linkPath} to ${targetPath}`,
      ),
    );
  }

  async readlink(remotePath: string): Promise<string> {
    const response = await this.request(
      (id) => encodeReadlink(id, remotePath),
      `readlink ${remotePath}`,
    );
    const entries = expectName(response);
    const first = entries[0];
    if (first === undefined) {
      throw new SftpError('SFTP_FAILURE', `Unable to read remote link: ${remotePath}`);
    }
    return first.filename;
  }

  async realpath(remotePath: string): Promise<string> {
    const response = await this.request(
      (id) => encodeRealpath(id, remotePath),
      `realpath ${remotePath}`,
    );
    const entries = expectName(response);
    const first = entries[0];
    if (first === undefined) {
      throw new SftpError('SFTP_FAILURE', `Unable to resolve remote path: ${remotePath}`);
    }
    return first.filename;
  }

  override async close(): Promise<void> {
    await this.shutdown();
  }

  private async statEntry(remotePath: string, follow: boolean): Promise<SftpEntry> {
    const response = await this.request(
      (id) => (follow ? encodeStat(id, remotePath) : encodeLstat(id, remotePath)),
      `${follow ? 'stat' : 'lstat'} ${remotePath}`,
    );
    const attrs = expectAttrs(response);
    return entryOf(posix.basename(remotePath) || remotePath, remotePath, attrs);
  }

  private async directoryEntry(directory: string, item: SftpNameEntry): Promise<SftpEntry> {
    const childPath = posix.join(directory, item.filename);
    const kind = fileKindFromMode(item.attrs.permissions);
    if (kind === null) {
      return await this.lstat(childPath);
    }
    return {
      name: item.filename,
      path: childPath,
      kind,
      size: item.attrs.size ?? 0,
      mtimeMs: item.attrs.mtimeMs ?? 0,
      mode: item.attrs.permissions ?? 0,
    };
  }

  private async mkdirOne(remotePath: string, tolerateExisting: boolean): Promise<void> {
    try {
      expectOkStatus(
        await this.request((id) => encodeMkdir(id, remotePath), `mkdir ${remotePath}`),
      );
    } catch (error) {
      if (!tolerateExisting) {
        throw error;
      }
      const existing = await this.statOrNull(remotePath);
      if (existing?.kind !== 'directory') {
        throw error;
      }
    }
  }

  private async statOrNull(remotePath: string): Promise<SftpEntry | null> {
    try {
      return await this.stat(remotePath);
    } catch (error) {
      if (isNoSuchFileError(error)) {
        return null;
      }
      throw error;
    }
  }

  private async closeHandleQuietly(handle: Uint8Array): Promise<void> {
    try {
      await this.closeHandle(handle);
    } catch {}
  }
}
