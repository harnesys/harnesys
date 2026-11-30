import type { SftpEntryKind } from '../../../domain/host/sftp.port.ts';
import { SftpProtocolError } from './sftp-protocol.error.ts';

export const SFTP_VERSION = 3;
export const SFTP_MAX_PACKET_BYTES = 256 * 1024;

export const SFTP_PACKET = {
  INIT: 1,
  VERSION: 2,
  OPEN: 3,
  CLOSE: 4,
  READ: 5,
  WRITE: 6,
  LSTAT: 7,
  FSTAT: 8,
  SETSTAT: 9,
  FSETSTAT: 10,
  OPENDIR: 11,
  READDIR: 12,
  REMOVE: 13,
  MKDIR: 14,
  RMDIR: 15,
  REALPATH: 16,
  STAT: 17,
  RENAME: 18,
  READLINK: 19,
  SYMLINK: 20,
  STATUS: 101,
  HANDLE: 102,
  DATA: 103,
  NAME: 104,
  ATTRS: 105,
  EXTENDED: 200,
} as const;

export type SftpPacketType = (typeof SFTP_PACKET)[keyof typeof SFTP_PACKET];

export const SFTP_STATUS = {
  OK: 0,
  EOF: 1,
  NO_SUCH_FILE: 2,
  PERMISSION_DENIED: 3,
  FAILURE: 4,
  BAD_MESSAGE: 5,
  NO_CONNECTION: 6,
  CONNECTION_LOST: 7,
  OP_UNSUPPORTED: 8,
} as const;

export const SFTP_OPEN_FLAGS = {
  READ: 0x00000001,
  WRITE: 0x00000002,
  APPEND: 0x00000004,
  CREAT: 0x00000008,
  TRUNC: 0x00000010,
  EXCL: 0x00000020,
} as const;

export const SFTP_ATTR_FLAGS = {
  SIZE: 0x00000001,
  UIDGID: 0x00000002,
  PERMISSIONS: 0x00000004,
  ACMODTIME: 0x00000008,
} as const;

const KNOWN_ATTR_FLAGS =
  SFTP_ATTR_FLAGS.SIZE |
  SFTP_ATTR_FLAGS.UIDGID |
  SFTP_ATTR_FLAGS.PERMISSIONS |
  SFTP_ATTR_FLAGS.ACMODTIME;

export const POSIX_RENAME_EXTENSION = 'posix-rename@openssh.com';

export interface SftpAttrs {
  size?: number;
  uid?: number;
  gid?: number;
  permissions?: number;
  atimeMs?: number;
  mtimeMs?: number;
}

const UTF8 = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

export class SftpWriter {
  private buffer = new Uint8Array(256);
  private view = new DataView(this.buffer.buffer);
  private length = 0;

  u8(value: number): this {
    this.ensure(1);
    this.view.setUint8(this.length, value);
    this.length += 1;
    return this;
  }

  u32(value: number): this {
    this.ensure(4);
    this.view.setUint32(this.length, value);
    this.length += 4;
    return this;
  }

  u64(value: number): this {
    this.ensure(8);
    this.view.setBigUint64(this.length, BigInt(Math.trunc(value)));
    this.length += 8;
    return this;
  }

  utf8(value: string): this {
    const bytes = UTF8.encode(value);
    this.u32(bytes.byteLength);
    return this.raw(bytes);
  }

  raw(value: Uint8Array): this {
    this.ensure(value.byteLength);
    this.buffer.set(value, this.length);
    this.length += value.byteLength;
    return this;
  }

  finish(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }

  private ensure(size: number): void {
    if (this.length + size <= this.buffer.byteLength) {
      return;
    }
    let capacity = this.buffer.byteLength;
    while (capacity < this.length + size) {
      capacity *= 2;
    }
    const next = new Uint8Array(capacity);
    next.set(this.buffer.subarray(0, this.length));
    this.buffer = next;
    this.view = new DataView(next.buffer);
  }
}

export class SftpReader {
  private readonly view: DataView;
  private offset = 0;

  constructor(private readonly buffer: Uint8Array) {
    this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }

  get remaining(): number {
    return this.buffer.byteLength - this.offset;
  }

  u8(): number {
    this.require(1);
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  u32(): number {
    this.require(4);
    const value = this.view.getUint32(this.offset);
    this.offset += 4;
    return value;
  }

  u64(): number {
    this.require(8);
    const value = this.view.getBigUint64(this.offset);
    this.offset += 8;
    if (value > BigInt(MAX_SAFE_INTEGER)) {
      throw new SftpProtocolError('SFTP uint64 value exceeds the safe integer range');
    }
    return Number(value);
  }

  utf8(): string {
    const length = this.u32();
    return UTF8_DECODER.decode(this.raw(length));
  }

  raw(length: number): Uint8Array {
    this.require(length);
    const value = this.buffer.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  private require(size: number): void {
    if (this.offset + size > this.buffer.byteLength) {
      throw new SftpProtocolError(
        `Truncated SFTP packet: need ${size} bytes, have ${this.buffer.byteLength - this.offset}`,
      );
    }
  }
}

function attrFlags(attrs: SftpAttrs): number {
  let flags = 0;
  if (attrs.size !== undefined) {
    flags |= SFTP_ATTR_FLAGS.SIZE;
  }
  if (attrs.uid !== undefined || attrs.gid !== undefined) {
    flags |= SFTP_ATTR_FLAGS.UIDGID;
  }
  if (attrs.permissions !== undefined) {
    flags |= SFTP_ATTR_FLAGS.PERMISSIONS;
  }
  if (attrs.atimeMs !== undefined || attrs.mtimeMs !== undefined) {
    flags |= SFTP_ATTR_FLAGS.ACMODTIME;
  }
  return flags;
}

function writeAttrs(writer: SftpWriter, attrs: SftpAttrs, flags: number): void {
  if (flags & SFTP_ATTR_FLAGS.SIZE) {
    writer.u64(attrs.size ?? 0);
  }
  if (flags & SFTP_ATTR_FLAGS.UIDGID) {
    writer.u32(attrs.uid ?? 0).u32(attrs.gid ?? 0);
  }
  if (flags & SFTP_ATTR_FLAGS.PERMISSIONS) {
    writer.u32(attrs.permissions ?? 0);
  }
  if (flags & SFTP_ATTR_FLAGS.ACMODTIME) {
    const atimeMs = attrs.atimeMs ?? attrs.mtimeMs ?? 0;
    const mtimeMs = attrs.mtimeMs ?? attrs.atimeMs ?? 0;
    writer.u32(Math.floor(atimeMs / 1000)).u32(Math.floor(mtimeMs / 1000));
  }
}

export function encodeAttrs(writer: SftpWriter, attrs: SftpAttrs = {}): void {
  const flags = attrFlags(attrs);
  writer.u32(flags);
  writeAttrs(writer, attrs, flags);
}

function readSize(reader: SftpReader, flags: number, attrs: SftpAttrs): void {
  if (flags & SFTP_ATTR_FLAGS.SIZE) {
    attrs.size = reader.u64();
  }
}

function readUidGid(reader: SftpReader, flags: number, attrs: SftpAttrs): void {
  if (flags & SFTP_ATTR_FLAGS.UIDGID) {
    attrs.uid = reader.u32();
    attrs.gid = reader.u32();
  }
}

function readPermissions(reader: SftpReader, flags: number, attrs: SftpAttrs): void {
  if (flags & SFTP_ATTR_FLAGS.PERMISSIONS) {
    attrs.permissions = reader.u32();
  }
}

function readTimes(reader: SftpReader, flags: number, attrs: SftpAttrs): void {
  if (flags & SFTP_ATTR_FLAGS.ACMODTIME) {
    attrs.atimeMs = reader.u32() * 1000;
    attrs.mtimeMs = reader.u32() * 1000;
  }
}

export function decodeAttrs(reader: SftpReader): SftpAttrs {
  const flags = reader.u32();
  if ((flags & ~KNOWN_ATTR_FLAGS) !== 0) {
    throw new SftpProtocolError(`Unsupported SFTP attribute flags: 0x${flags.toString(16)}`);
  }
  const attrs: SftpAttrs = {};
  readSize(reader, flags, attrs);
  readUidGid(reader, flags, attrs);
  readPermissions(reader, flags, attrs);
  readTimes(reader, flags, attrs);
  return attrs;
}

export function fileKindFromMode(mode: number | undefined): SftpEntryKind | null {
  if (mode === undefined) {
    return null;
  }
  switch (mode & 0o170000) {
    case 0o100000:
      return 'file';
    case 0o040000:
      return 'directory';
    case 0o120000:
      return 'symlink';
    default:
      return 'other';
  }
}
