import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import type { SftpEntry } from '../../../domain/host/sftp.port.ts';
import { SftpError } from '../../../domain/host/sftp.port.ts';
import { isEofError, isNoSuchFileError, isStatusError } from './sftp.error.ts';
import { SFTP_OPEN_FLAGS, SFTP_STATUS } from './sftp-attrs.ts';
import {
  encodePosixRename,
  encodeRead,
  encodeRemove,
  encodeRename,
  encodeSetstat,
  encodeWrite,
  expectData,
  expectOkStatus,
  type SftpResponse,
} from './sftp-codec.ts';
import { SftpProtocolError } from './sftp-protocol.error.ts';
import type { SftpFileChannel } from './sftp-transport.types.ts';

export const SFTP_READ_CHUNK_BYTES = 32 * 1024;
export const SFTP_READ_WINDOW = 16;
export const SFTP_MAX_READ_BYTES = 128 * 1024 * 1024;
const WRITE_CHUNK_BYTES = 32 * 1024;

export interface SftpTransferChannel extends SftpFileChannel {
  lstat(remotePath: string): Promise<SftpEntry>;
}

interface ReadRequest {
  offset: number;
  length: number;
}

interface ReadWindowResult {
  filled: number;
  done: boolean;
}

export async function readRemoteFile(
  channel: SftpFileChannel,
  remotePath: string,
  size: number,
): Promise<Uint8Array> {
  if (size > SFTP_MAX_READ_BYTES) {
    throw new SftpError(
      'SFTP_FAILURE',
      `File is too large to read over SFTP: ${remotePath} (${size} bytes, limit ${SFTP_MAX_READ_BYTES})`,
    );
  }
  const output = new Uint8Array(size);
  if (size === 0) {
    return output;
  }
  const handle = await channel.openHandle(remotePath, SFTP_OPEN_FLAGS.READ);
  let filled = 0;
  try {
    let offset = 0;
    while (offset < size) {
      const requests: ReadRequest[] = [];
      while (requests.length < SFTP_READ_WINDOW && offset < size) {
        const length = Math.min(SFTP_READ_CHUNK_BYTES, size - offset);
        requests.push({ offset, length });
        offset += length;
      }
      const results = await Promise.allSettled(
        requests.map((request) =>
          channel.request(
            (id) => encodeRead(id, handle, request.offset, request.length),
            `read ${remotePath}`,
          ),
        ),
      );
      const window = applyReadWindow(output, requests, results, filled);
      filled = window.filled;
      if (window.done) {
        break;
      }
    }
    return filled === output.byteLength ? output : output.subarray(0, filled);
  } finally {
    await closeQuietly(channel, handle);
  }
}

function applyReadWindow(
  output: Uint8Array,
  requests: ReadRequest[],
  results: PromiseSettledResult<SftpResponse>[],
  previousFilled: number,
): ReadWindowResult {
  let filled = previousFilled;
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    if (result === undefined) {
      continue;
    }
    if (result.status === 'rejected') {
      if (isEofError(result.reason)) {
        return { filled, done: true };
      }
      throw result.reason;
    }
    const request = requests[index];
    if (request === undefined) {
      continue;
    }
    const chunk = expectData(result.value);
    if (chunk.byteLength > request.length) {
      throw new SftpProtocolError(
        `SFTP server returned ${chunk.byteLength} bytes for a ${request.length}-byte read`,
      );
    }
    output.set(chunk, request.offset);
    filled = Math.max(filled, request.offset + chunk.byteLength);
    if (chunk.byteLength < request.length) {
      return { filled, done: true };
    }
  }
  return { filled, done: false };
}

export async function writeRemoteFile(
  channel: SftpTransferChannel,
  remotePath: string,
  data: Uint8Array,
  requestedMode?: number,
): Promise<void> {
  const existing = await lstatOrNull(channel, remotePath);
  if (existing?.kind === 'directory') {
    throw new SftpError('SFTP_FAILURE', `Refusing to overwrite a directory: ${remotePath}`);
  }
  if (existing?.kind === 'symlink') {
    throw new SftpError('SFTP_FAILURE', `Refusing to write through a symlink: ${remotePath}`);
  }
  const mode = existing !== null ? existing.mode & 0o7777 : (requestedMode ?? 0o644);
  const tempPath = tempSibling(remotePath);
  try {
    const handle = await channel.openHandle(
      tempPath,
      SFTP_OPEN_FLAGS.WRITE | SFTP_OPEN_FLAGS.CREAT | SFTP_OPEN_FLAGS.TRUNC,
      { permissions: mode },
    );
    try {
      await writeChunks(channel, handle, remotePath, data);
    } finally {
      await closeQuietly(channel, handle);
    }
    expectOkStatus(
      await channel.request(
        (id) => encodeSetstat(id, tempPath, { permissions: mode }),
        `setstat ${tempPath}`,
      ),
    );
    await renameIntoPlace(channel, tempPath, remotePath);
  } catch (error) {
    await removeQuietly(channel, tempPath);
    throw error;
  }
}

async function writeChunks(
  channel: SftpFileChannel,
  handle: Uint8Array,
  remotePath: string,
  data: Uint8Array,
): Promise<void> {
  for (let offset = 0; offset < data.byteLength; offset += WRITE_CHUNK_BYTES) {
    const end = Math.min(offset + WRITE_CHUNK_BYTES, data.byteLength);
    const chunk = data.subarray(offset, end);
    expectOkStatus(
      await channel.request((id) => encodeWrite(id, handle, offset, chunk), `write ${remotePath}`),
    );
  }
}

async function renameIntoPlace(
  channel: SftpFileChannel,
  fromPath: string,
  toPath: string,
): Promise<void> {
  try {
    expectOkStatus(
      await channel.request(
        (id) => encodePosixRename(id, fromPath, toPath),
        `posix-rename ${fromPath} to ${toPath}`,
      ),
    );
    return;
  } catch (error) {
    if (!isStatusError(error, SFTP_STATUS.OP_UNSUPPORTED)) {
      throw error;
    }
  }
  await removeIfExists(channel, toPath);
  expectOkStatus(
    await channel.request(
      (id) => encodeRename(id, fromPath, toPath),
      `rename ${fromPath} to ${toPath}`,
    ),
  );
}

export async function removeIfExists(channel: SftpFileChannel, remotePath: string): Promise<void> {
  try {
    expectOkStatus(
      await channel.request((id) => encodeRemove(id, remotePath), `remove ${remotePath}`),
    );
  } catch (error) {
    if (!isNoSuchFileError(error)) {
      throw error;
    }
  }
}

async function removeQuietly(channel: SftpFileChannel, remotePath: string): Promise<void> {
  try {
    await removeIfExists(channel, remotePath);
  } catch {}
}

async function closeQuietly(channel: SftpFileChannel, handle: Uint8Array): Promise<void> {
  try {
    await channel.closeHandle(handle);
  } catch {}
}

async function lstatOrNull(
  channel: SftpTransferChannel,
  remotePath: string,
): Promise<SftpEntry | null> {
  try {
    return await channel.lstat(remotePath);
  } catch (error) {
    if (isNoSuchFileError(error)) {
      return null;
    }
    throw error;
  }
}

function tempSibling(remotePath: string): string {
  const directory = posix.dirname(remotePath);
  const name = posix.basename(remotePath);
  return posix.join(directory, `.${name}.harnesys-tmp-${randomUUID().slice(0, 8)}`);
}
