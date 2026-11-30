import { describe, expect, test } from 'bun:test';
import type { SftpErrorCode } from '../../../domain/host/sftp.port.ts';
import { SftpError } from '../../../domain/host/sftp.port.ts';
import { SftpStatusException, SftpUnavailableError, sftpStatusError } from './sftp.error.ts';
import {
  decodeAttrs,
  encodeAttrs,
  POSIX_RENAME_EXTENSION,
  SFTP_ATTR_FLAGS,
  SFTP_MAX_PACKET_BYTES,
  SFTP_OPEN_FLAGS,
  SFTP_PACKET,
  SFTP_STATUS,
  SftpReader,
  SftpWriter,
} from './sftp-attrs.ts';
import {
  decodeSftpPacket,
  encodeClose,
  encodeFsetstat,
  encodeFstat,
  encodeInit,
  encodeLstat,
  encodeMkdir,
  encodeOpen,
  encodeOpendir,
  encodePosixRename,
  encodeRead,
  encodeReaddir,
  encodeReadlink,
  encodeRealpath,
  encodeRemove,
  encodeRename,
  encodeRmdir,
  encodeSetstat,
  encodeStat,
  encodeSymlink,
  encodeWrite,
} from './sftp-codec.ts';
import { type SftpFrame, SftpFramer } from './sftp-framer.ts';
import { SftpProtocolError } from './sftp-protocol.error.ts';

function bytes(value: string): Uint8Array {
  const clean = value.replaceAll(' ', '');
  const output = new Uint8Array(clean.length / 2);
  for (let index = 0; index < output.length; index += 1) {
    output[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return output;
}

function hex(value: Uint8Array): string {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function frameOf(packet: Uint8Array): SftpFrame {
  const framer = new SftpFramer();
  framer.push(packet);
  const frame = framer.next();
  if (frame === null) {
    throw new Error('expected a complete SFTP frame');
  }
  return frame;
}

function bodyOf(packet: Uint8Array): SftpReader {
  return new SftpReader(frameOf(packet).body);
}

describe('SFTP v3 golden packets', () => {
  test('INIT carries protocol version 3', () => {
    expect(hex(encodeInit())).toBe('000000050100000003');
    const body = bodyOf(encodeInit());
    expect(body.u32()).toBe(3);
    expect(body.remaining).toBe(0);
  });

  test('VERSION decodes the negotiated version and extensions', () => {
    const packet = bytes('00000005 02 00000003');
    const response = decodeSftpPacket(frameOf(packet));
    expect(response).toEqual({ type: 'VERSION', version: 3, extensions: {} });
  });

  test('OPEN carries path, flags, and attributes', () => {
    const packet = encodeOpen(7, '/tmp/a.txt', SFTP_OPEN_FLAGS.READ | SFTP_OPEN_FLAGS.WRITE, {
      permissions: 0o644,
    });
    expect(hex(packet)).toBe(
      '0000001f03000000070000000a2f746d702f612e7478740000000300000004000001a4',
    );
    const body = bodyOf(packet);
    expect(body.u32()).toBe(7);
    expect(body.utf8()).toBe('/tmp/a.txt');
    expect(body.u32()).toBe(SFTP_OPEN_FLAGS.READ | SFTP_OPEN_FLAGS.WRITE);
    expect(decodeAttrs(body).permissions).toBe(0o644);
  });

  test('CLOSE carries an opaque handle', () => {
    const packet = encodeClose(9, Uint8Array.from([1, 2, 3]));
    expect(hex(packet)).toBe('0000000c040000000900000003010203');
  });

  test('READ and WRITE carry offset and payload', () => {
    const read = bodyOf(encodeRead(6, Uint8Array.from([0xaa]), 123456789, 32768));
    expect(read.u32()).toBe(6);
    expect(Array.from(read.raw(read.u32()))).toEqual([0xaa]);
    expect(read.u64()).toBe(123456789);
    expect(read.u32()).toBe(32768);
    const write = bodyOf(encodeWrite(5, Uint8Array.from([0xaa]), 4096, Uint8Array.from([1, 2, 3])));
    expect(write.u32()).toBe(5);
    expect(Array.from(write.raw(write.u32()))).toEqual([0xaa]);
    expect(write.u64()).toBe(4096);
    expect(Array.from(write.raw(write.u32()))).toEqual([1, 2, 3]);
  });

  test('SETSTAT carries a permission attribute', () => {
    expect(hex(encodeSetstat(3, '/x', { permissions: 0o600 }))).toBe(
      '000000130900000003000000022f780000000400000180',
    );
  });

  test('posix-rename uses the extended request', () => {
    const frame = frameOf(encodePosixRename(2, '/a', '/b'));
    expect(frame.type).toBe(SFTP_PACKET.EXTENDED);
    const body = new SftpReader(frame.body);
    expect(body.u32()).toBe(2);
    expect(body.utf8()).toBe(POSIX_RENAME_EXTENSION);
    expect(body.utf8()).toBe('/a');
    expect(body.utf8()).toBe('/b');
  });

  test('SYMLINK sends target first and link second', () => {
    const frame = frameOf(encodeSymlink(4, '/target', '/link'));
    expect(frame.type).toBe(SFTP_PACKET.SYMLINK);
    const body = new SftpReader(frame.body);
    expect(body.u32()).toBe(4);
    expect(body.utf8()).toBe('/target');
    expect(body.utf8()).toBe('/link');
  });

  test('READLINK round-trips the link path and decodes its NAME target', () => {
    const request = bodyOf(encodeReadlink(5, '/link'));
    expect(request.u32()).toBe(5);
    expect(request.utf8()).toBe('/link');
    const response = decodeSftpPacket(
      frameOf(bytes('00000019 68 00000005 00000001 00000002 2f74 00000002 2f74 00000000')),
    );
    expect(response.type).toBe('NAME');
    if (response.type === 'NAME') {
      expect(response.entries[0]?.filename).toBe('/t');
    }
  });
});

describe('SFTP v3 response fixtures', () => {
  test('STATUS decodes code, message, and language', () => {
    const packet = bytes(
      '0000001d 65 00000005 00000002 0000000c 4e6f20737563682066696c65 00000000',
    );
    const response = decodeSftpPacket(frameOf(packet));
    expect(response).toEqual({
      type: 'STATUS',
      id: 5,
      status: SFTP_STATUS.NO_SUCH_FILE,
      message: 'No such file',
      language: '',
    });
  });

  test('HANDLE decodes opaque bytes', () => {
    const response = decodeSftpPacket(frameOf(bytes('0000000d 66 0000000b 00000004 deadbeef')));
    expect(response.type).toBe('HANDLE');
    if (response.type === 'HANDLE') {
      expect(Array.from(response.handle)).toEqual([0xde, 0xad, 0xbe, 0xef]);
    }
  });

  test('DATA decodes payload bytes', () => {
    const response = decodeSftpPacket(frameOf(bytes('0000000d 67 0000000c 00000004 01020304')));
    expect(response.type).toBe('DATA');
    if (response.type === 'DATA') {
      expect(Array.from(response.data)).toEqual([1, 2, 3, 4]);
    }
  });

  test('NAME decodes entries with attributes', () => {
    const packet = bytes(
      '00000037 68 00000003 00000002' +
        '00000001 61 00000001 61 00000005 0000000000000005 000081a4' +
        '00000002 2e2e 00000002 2e2e 00000004 000041ed',
    );
    const response = decodeSftpPacket(frameOf(packet));
    expect(response.type).toBe('NAME');
    if (response.type === 'NAME') {
      expect(response.entries.map((entry) => entry.filename)).toEqual(['a', '..']);
      expect(response.entries[0]?.attrs).toEqual({ size: 5, permissions: 0o100644 });
      expect(response.entries[1]?.attrs).toEqual({ permissions: 0o040755 });
    }
  });

  test('ATTRS decodes permission-only attributes', () => {
    const response = decodeSftpPacket(frameOf(bytes('0000000d 69 00000003 00000004 000001a4')));
    expect(response).toEqual({
      type: 'ATTRS',
      id: 3,
      attrs: { permissions: 0o644 },
    });
  });
});

describe('SFTP attribute codec', () => {
  test('round-trips every v3 attribute flag', () => {
    const writer = new SftpWriter();
    encodeAttrs(writer, {
      size: 1234,
      uid: 501,
      gid: 20,
      permissions: 0o100644,
      atimeMs: 1_700_000_000_000,
      mtimeMs: 1_700_000_100_000,
    });
    expect(decodeAttrs(new SftpReader(writer.finish()))).toEqual({
      size: 1234,
      uid: 501,
      gid: 20,
      permissions: 0o100644,
      atimeMs: 1_700_000_000_000,
      mtimeMs: 1_700_000_100_000,
    });
  });

  test('encodes the attribute flag mask', () => {
    const writer = new SftpWriter();
    encodeAttrs(writer, { permissions: 0o644 });
    const reader = new SftpReader(writer.finish());
    expect(reader.u32()).toBe(SFTP_ATTR_FLAGS.PERMISSIONS);
    expect(reader.u32()).toBe(0o644);
  });

  test('rejects unknown attribute flags', () => {
    const writer = new SftpWriter().u32(0x40);
    expect(() => decodeAttrs(new SftpReader(writer.finish()))).toThrow(SftpProtocolError);
  });
});

describe('SFTP request catalogue', () => {
  const handle = Uint8Array.from([7]);
  const requests: Array<[string, Uint8Array, number]> = [
    ['OPEN', encodeOpen(1, '/p', SFTP_OPEN_FLAGS.READ), SFTP_PACKET.OPEN],
    ['CLOSE', encodeClose(1, handle), SFTP_PACKET.CLOSE],
    ['READ', encodeRead(1, handle, 0, 1024), SFTP_PACKET.READ],
    ['WRITE', encodeWrite(1, handle, 0, Uint8Array.from([1])), SFTP_PACKET.WRITE],
    ['LSTAT', encodeLstat(1, '/p'), SFTP_PACKET.LSTAT],
    ['FSTAT', encodeFstat(1, handle), SFTP_PACKET.FSTAT],
    ['SETSTAT', encodeSetstat(1, '/p', { permissions: 0o644 }), SFTP_PACKET.SETSTAT],
    ['FSETSTAT', encodeFsetstat(1, handle, { permissions: 0o644 }), SFTP_PACKET.FSETSTAT],
    ['OPENDIR', encodeOpendir(1, '/p'), SFTP_PACKET.OPENDIR],
    ['READDIR', encodeReaddir(1, handle), SFTP_PACKET.READDIR],
    ['REMOVE', encodeRemove(1, '/p'), SFTP_PACKET.REMOVE],
    ['MKDIR', encodeMkdir(1, '/p'), SFTP_PACKET.MKDIR],
    ['RMDIR', encodeRmdir(1, '/p'), SFTP_PACKET.RMDIR],
    ['REALPATH', encodeRealpath(1, '/p'), SFTP_PACKET.REALPATH],
    ['STAT', encodeStat(1, '/p'), SFTP_PACKET.STAT],
    ['RENAME', encodeRename(1, '/a', '/b'), SFTP_PACKET.RENAME],
    ['READLINK', encodeReadlink(1, '/p'), SFTP_PACKET.READLINK],
    ['SYMLINK', encodeSymlink(1, '/a', '/b'), SFTP_PACKET.SYMLINK],
    ['EXTENDED', encodePosixRename(1, '/a', '/b'), SFTP_PACKET.EXTENDED],
  ];
  for (const [label, packet, expectedType] of requests) {
    test(`${label} carries the v3 packet type and request id`, () => {
      const frame = frameOf(packet);
      expect(frame.type).toBe(expectedType);
      expect(new SftpReader(frame.body).u32()).toBe(1);
    });
  }
});

describe('SFTP framing', () => {
  test('reassembles packets split across chunks and coalesced in one chunk', () => {
    const first = encodeInit();
    const second = encodeClose(42, Uint8Array.from([9]));
    const combined = new Uint8Array(first.byteLength + second.byteLength);
    combined.set(first, 0);
    combined.set(second, first.byteLength);
    const framer = new SftpFramer();
    framer.push(combined.subarray(0, 2));
    expect(framer.next()).toBeNull();
    framer.push(combined.subarray(2, first.byteLength + 1));
    expect(framer.next()?.type).toBe(SFTP_PACKET.INIT);
    framer.push(combined.subarray(first.byteLength + 1));
    const close = framer.next();
    expect(close?.type).toBe(SFTP_PACKET.CLOSE);
    if (close !== null) {
      expect(new SftpReader(close.body).u32()).toBe(42);
    }
    expect(framer.next()).toBeNull();
  });

  test('rejects packets over the declared maximum', () => {
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, SFTP_MAX_PACKET_BYTES + 1);
    const framer = new SftpFramer();
    framer.push(header);
    expect(() => framer.next()).toThrow(SftpProtocolError);
  });

  test('rejects zero-length packets', () => {
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, 0);
    const framer = new SftpFramer();
    framer.push(header);
    expect(() => framer.next()).toThrow(SftpProtocolError);
  });
});

describe('SFTP status mapping', () => {
  test('maps file errors to SftpError codes', () => {
    const cases: Array<[number, SftpErrorCode]> = [
      [SFTP_STATUS.EOF, 'SFTP_EOF'],
      [SFTP_STATUS.NO_SUCH_FILE, 'SFTP_NO_SUCH_FILE'],
      [SFTP_STATUS.PERMISSION_DENIED, 'SFTP_PERMISSION_DENIED'],
      [SFTP_STATUS.FAILURE, 'SFTP_FAILURE'],
      [SFTP_STATUS.OP_UNSUPPORTED, 'SFTP_FAILURE'],
    ];
    for (const [status, code] of cases) {
      const error = sftpStatusError(status, 'failure');
      expect(error).toBeInstanceOf(SftpError);
      if (error instanceof SftpError) {
        expect(error.code).toBe(code);
      }
    }
  });

  test('maps connection loss to SFTP_UNAVAILABLE', () => {
    expect(sftpStatusError(SFTP_STATUS.NO_CONNECTION, 'lost')).toBeInstanceOf(SftpUnavailableError);
    expect(sftpStatusError(SFTP_STATUS.CONNECTION_LOST, 'lost')).toBeInstanceOf(
      SftpUnavailableError,
    );
  });

  test('keeps the raw status on typed status errors', () => {
    const error = sftpStatusError(SFTP_STATUS.OP_UNSUPPORTED, 'unsupported');
    expect(error).toBeInstanceOf(SftpStatusException);
    if (error instanceof SftpStatusException) {
      expect(error.sftpStatus).toBe(SFTP_STATUS.OP_UNSUPPORTED);
    }
  });
});
