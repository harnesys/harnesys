import { sftpStatusError } from './sftp.error.ts';
import {
  decodeAttrs,
  encodeAttrs,
  POSIX_RENAME_EXTENSION,
  SFTP_PACKET,
  SFTP_STATUS,
  SFTP_VERSION,
  type SftpAttrs,
  SftpReader,
  SftpWriter,
} from './sftp-attrs.ts';
import type { SftpFrame } from './sftp-framer.ts';
import { SftpProtocolError } from './sftp-protocol.error.ts';

function packet(type: number, build: (writer: SftpWriter) => void): Uint8Array {
  const bodyWriter = new SftpWriter();
  build(bodyWriter);
  const body = bodyWriter.finish();
  return new SftpWriter()
    .u32(body.byteLength + 1)
    .u8(type)
    .raw(body)
    .finish();
}

function requestPacket(type: number, id: number, build?: (writer: SftpWriter) => void): Uint8Array {
  return packet(type, (writer) => {
    writer.u32(id);
    build?.(writer);
  });
}

function writeHandle(writer: SftpWriter, handle: Uint8Array): void {
  writer.u32(handle.byteLength).raw(handle);
}

export function encodeInit(version: number = SFTP_VERSION): Uint8Array {
  return packet(SFTP_PACKET.INIT, (writer) => writer.u32(version));
}

export function encodeOpen(
  id: number,
  remotePath: string,
  pflags: number,
  attrs: SftpAttrs = {},
): Uint8Array {
  return requestPacket(SFTP_PACKET.OPEN, id, (writer) => {
    writer.utf8(remotePath).u32(pflags);
    encodeAttrs(writer, attrs);
  });
}

export function encodeClose(id: number, handle: Uint8Array): Uint8Array {
  return requestPacket(SFTP_PACKET.CLOSE, id, (writer) => writeHandle(writer, handle));
}

export function encodeRead(
  id: number,
  handle: Uint8Array,
  offset: number,
  length: number,
): Uint8Array {
  return requestPacket(SFTP_PACKET.READ, id, (writer) => {
    writeHandle(writer, handle);
    writer.u64(offset).u32(length);
  });
}

export function encodeWrite(
  id: number,
  handle: Uint8Array,
  offset: number,
  data: Uint8Array,
): Uint8Array {
  return requestPacket(SFTP_PACKET.WRITE, id, (writer) => {
    writeHandle(writer, handle);
    writer.u64(offset).u32(data.byteLength).raw(data);
  });
}

export function encodeLstat(id: number, remotePath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.LSTAT, id, (writer) => writer.utf8(remotePath));
}

export function encodeFstat(id: number, handle: Uint8Array): Uint8Array {
  return requestPacket(SFTP_PACKET.FSTAT, id, (writer) => writeHandle(writer, handle));
}

export function encodeSetstat(id: number, remotePath: string, attrs: SftpAttrs): Uint8Array {
  return requestPacket(SFTP_PACKET.SETSTAT, id, (writer) => {
    writer.utf8(remotePath);
    encodeAttrs(writer, attrs);
  });
}

export function encodeFsetstat(id: number, handle: Uint8Array, attrs: SftpAttrs): Uint8Array {
  return requestPacket(SFTP_PACKET.FSETSTAT, id, (writer) => {
    writeHandle(writer, handle);
    encodeAttrs(writer, attrs);
  });
}

export function encodeOpendir(id: number, remotePath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.OPENDIR, id, (writer) => writer.utf8(remotePath));
}

export function encodeReaddir(id: number, handle: Uint8Array): Uint8Array {
  return requestPacket(SFTP_PACKET.READDIR, id, (writer) => writeHandle(writer, handle));
}

export function encodeRemove(id: number, remotePath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.REMOVE, id, (writer) => writer.utf8(remotePath));
}

export function encodeMkdir(id: number, remotePath: string, attrs: SftpAttrs = {}): Uint8Array {
  return requestPacket(SFTP_PACKET.MKDIR, id, (writer) => {
    writer.utf8(remotePath);
    encodeAttrs(writer, attrs);
  });
}

export function encodeRmdir(id: number, remotePath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.RMDIR, id, (writer) => writer.utf8(remotePath));
}

export function encodeRealpath(id: number, remotePath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.REALPATH, id, (writer) => writer.utf8(remotePath));
}

export function encodeStat(id: number, remotePath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.STAT, id, (writer) => writer.utf8(remotePath));
}

export function encodeRename(id: number, fromPath: string, toPath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.RENAME, id, (writer) => {
    writer.utf8(fromPath).utf8(toPath);
  });
}

export function encodeReadlink(id: number, remotePath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.READLINK, id, (writer) => writer.utf8(remotePath));
}

export function encodeSymlink(id: number, targetPath: string, linkPath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.SYMLINK, id, (writer) => {
    writer.utf8(targetPath).utf8(linkPath);
  });
}

export function encodePosixRename(id: number, fromPath: string, toPath: string): Uint8Array {
  return requestPacket(SFTP_PACKET.EXTENDED, id, (writer) => {
    writer.utf8(POSIX_RENAME_EXTENSION).utf8(fromPath).utf8(toPath);
  });
}

export interface SftpVersionResponse {
  type: 'VERSION';
  version: number;
  extensions: Record<string, string>;
}

export interface SftpStatusResponse {
  type: 'STATUS';
  id: number;
  status: number;
  message: string;
  language: string;
}

export interface SftpHandleResponse {
  type: 'HANDLE';
  id: number;
  handle: Uint8Array;
}

export interface SftpDataResponse {
  type: 'DATA';
  id: number;
  data: Uint8Array;
}

export interface SftpNameEntry {
  filename: string;
  longname: string;
  attrs: SftpAttrs;
}

export interface SftpNameResponse {
  type: 'NAME';
  id: number;
  entries: SftpNameEntry[];
}

export interface SftpAttrsResponse {
  type: 'ATTRS';
  id: number;
  attrs: SftpAttrs;
}

export type SftpResponse =
  | SftpVersionResponse
  | SftpStatusResponse
  | SftpHandleResponse
  | SftpDataResponse
  | SftpNameResponse
  | SftpAttrsResponse;

function decodeVersion(reader: SftpReader): SftpVersionResponse {
  const version = reader.u32();
  const extensions: Record<string, string> = {};
  while (reader.remaining > 0) {
    const name = reader.utf8();
    extensions[name] = reader.utf8();
  }
  return { type: 'VERSION', version, extensions };
}

function decodeStatus(id: number, reader: SftpReader): SftpStatusResponse {
  const status = reader.u32();
  const message = reader.remaining > 0 ? reader.utf8() : '';
  const language = reader.remaining > 0 ? reader.utf8() : '';
  return { type: 'STATUS', id, status, message, language };
}

function decodeName(id: number, reader: SftpReader): SftpNameResponse {
  const count = reader.u32();
  const entries: SftpNameEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    entries.push({
      filename: reader.utf8(),
      longname: reader.utf8(),
      attrs: decodeAttrs(reader),
    });
  }
  return { type: 'NAME', id, entries };
}

export function decodeSftpPacket(frame: SftpFrame): SftpResponse {
  const reader = new SftpReader(frame.body);
  if (frame.type === SFTP_PACKET.VERSION) {
    return decodeVersion(reader);
  }
  const id = reader.u32();
  switch (frame.type) {
    case SFTP_PACKET.STATUS:
      return decodeStatus(id, reader);
    case SFTP_PACKET.HANDLE:
      return { type: 'HANDLE', id, handle: reader.raw(reader.u32()) };
    case SFTP_PACKET.DATA:
      return { type: 'DATA', id, data: reader.raw(reader.u32()) };
    case SFTP_PACKET.NAME:
      return decodeName(id, reader);
    case SFTP_PACKET.ATTRS:
      return { type: 'ATTRS', id, attrs: decodeAttrs(reader) };
    default:
      throw new SftpProtocolError(`Unexpected SFTP packet type: ${frame.type}`);
  }
}

function unexpectedPacket(expected: string, response: SftpResponse): SftpProtocolError {
  return new SftpProtocolError(`Expected SFTP ${expected} response, received ${response.type}`);
}

export function expectHandle(response: SftpResponse): Uint8Array {
  if (response.type !== 'HANDLE') {
    throw unexpectedPacket('HANDLE', response);
  }
  return response.handle;
}

export function expectAttrs(response: SftpResponse): SftpAttrs {
  if (response.type !== 'ATTRS') {
    throw unexpectedPacket('ATTRS', response);
  }
  return response.attrs;
}

export function expectName(response: SftpResponse): SftpNameEntry[] {
  if (response.type !== 'NAME') {
    throw unexpectedPacket('NAME', response);
  }
  return response.entries;
}

export function expectData(response: SftpResponse): Uint8Array {
  if (response.type !== 'DATA') {
    throw unexpectedPacket('DATA', response);
  }
  return response.data;
}

export function expectOkStatus(response: SftpResponse): void {
  if (response.type !== 'STATUS') {
    throw unexpectedPacket('STATUS', response);
  }
  if (response.status !== SFTP_STATUS.OK) {
    throw sftpStatusError(response.status, response.message);
  }
}
