import { isAbsolute, resolve } from 'node:path';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { isInside } from './org-data-pack.paths.ts';

export const TAR_BLOCK_SIZE = 512;
export const MAX_METADATA_ENTRY_BYTES = 1024 * 1024;

export interface PaxAttributes {
  path?: string;
  size?: number;
}

export type TarEntryKind = 'file' | 'dir' | 'pax-local' | 'pax-global' | 'gnu-longname';

export interface ParsedTarHeader {
  kind: TarEntryKind;
  rawPath: string;
  size: number;
  mode: number;
}

export interface NormalizedEntryPath {
  relPath: string;
  targetPath: string;
  segments: string[];
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const DRIVE_PREFIX_PATTERN = /^[a-zA-Z]:/;
const OCTAL_PATTERN = /^[0-7]+$/;
const POSITIVE_INT_PATTERN = /^[1-9][0-9]*$/;
const NON_NEG_INT_PATTERN = /^[0-9]+$/;

export function isZeroBlock(block: Uint8Array): boolean {
  for (let i = 0; i < block.byteLength; i += 1) {
    if (block[i] !== 0) {
      return false;
    }
  }
  return true;
}

export function paddingForSize(size: number): number {
  const remainder = size % TAR_BLOCK_SIZE;
  return remainder === 0 ? 0 : TAR_BLOCK_SIZE - remainder;
}

export function verifyHeaderChecksum(block: Uint8Array): void {
  const expected = parseOctalField(block.subarray(148, 156));
  if (expected === null) {
    throw new OrgBackupInvalidException('archive contains a corrupted tar header checksum');
  }
  let unsignedSum = 0;
  let signedSum = 0;
  for (let i = 0; i < TAR_BLOCK_SIZE; i += 1) {
    const byte = i >= 148 && i < 156 ? 0x20 : (block[i] ?? 0);
    unsignedSum += byte;
    signedSum += byte > 127 ? byte - 256 : byte;
  }
  if (expected !== unsignedSum && expected !== signedSum) {
    throw new OrgBackupInvalidException('archive contains a corrupted tar header');
  }
}

export function parseTarHeader(
  block: Uint8Array,
  paxGlobal: PaxAttributes,
  paxLocal: PaxAttributes | null,
  gnuLongName: string | null,
): ParsedTarHeader {
  verifyHeaderChecksum(block);
  const typeByte = block[156] ?? 0;
  const headerSize = parseTarSize(block.subarray(124, 136));
  const mode = parseTarMode(block.subarray(100, 108));
  const ustarPath = parseUstarPath(block);
  const isMetadata = typeByte === 0x78 || typeByte === 0x67 || typeByte === 0x4c;
  const rawPath = isMetadata
    ? ustarPath
    : (paxLocal?.path ?? gnuLongName ?? paxGlobal.path ?? ustarPath);
  const size = isMetadata ? headerSize : (paxLocal?.size ?? paxGlobal.size ?? headerSize);
  const kind = classifyEntryType(typeByte, rawPath, size);
  return { kind, rawPath, size, mode };
}

export function parsePaxRecords(payload: Uint8Array): PaxAttributes {
  const result: PaxAttributes = {};
  let pos = 0;
  while (pos < payload.byteLength) {
    const spaceIdx = payload.indexOf(0x20, pos);
    if (spaceIdx <= pos) {
      throw new OrgBackupInvalidException('archive contains a malformed PAX header');
    }
    const lenText = utf8Decoder.decode(payload.subarray(pos, spaceIdx));
    if (!POSITIVE_INT_PATTERN.test(lenText)) {
      throw new OrgBackupInvalidException('archive contains an invalid PAX record length');
    }
    const recordLen = Number.parseInt(lenText, 10);
    const headerPrefixLen = spaceIdx - pos + 1;
    if (
      !Number.isSafeInteger(recordLen) ||
      recordLen <= headerPrefixLen ||
      pos + recordLen > payload.byteLength ||
      payload[pos + recordLen - 1] !== 0x0a
    ) {
      throw new OrgBackupInvalidException('archive contains a truncated or invalid PAX record');
    }
    const body = payload.subarray(spaceIdx + 1, pos + recordLen - 1);
    applyPaxRecord(body, result);
    pos += recordLen;
  }
  return result;
}

export function parseGnuLongName(payload: Uint8Array): string {
  let end = payload.byteLength;
  while (end > 0 && payload[end - 1] === 0) {
    end -= 1;
  }
  const trimmed = payload.subarray(0, end);
  if (trimmed.includes(0)) {
    throw new OrgBackupInvalidException('archive GNU long name contains a NUL byte');
  }
  return utf8Decoder.decode(trimmed);
}

export function validateAndNormalizeEntryPath(
  rawPath: string,
  kind: 'file' | 'dir',
  destRoot: string,
): NormalizedEntryPath | null {
  assertSafeRawPath(rawPath);
  const segments = extractSafeSegments(rawPath);
  if (segments.length === 0) {
    if (kind === 'dir') {
      return null;
    }
    throw new OrgBackupInvalidException('archive contains a file with an empty path');
  }
  if (kind === 'file' && rawPath.endsWith('/')) {
    throw new OrgBackupInvalidException(`archive contains an invalid file path: ${rawPath}`);
  }
  const relPath = segments.join('/');
  const targetPath = resolve(destRoot, relPath);
  if (!isInside(destRoot, targetPath) || targetPath === destRoot) {
    throw new OrgBackupInvalidException(`archive path escapes destination: ${rawPath}`);
  }
  return { relPath, targetPath, segments };
}

function assertSafeRawPath(rawPath: string): void {
  if (
    rawPath.includes('\0') ||
    rawPath.includes('\\') ||
    rawPath.startsWith('/') ||
    isAbsolute(rawPath) ||
    DRIVE_PREFIX_PATTERN.test(rawPath)
  ) {
    throw new OrgBackupInvalidException(`archive contains an unsafe path: ${rawPath}`);
  }
}

function extractSafeSegments(rawPath: string): string[] {
  const segments: string[] = [];
  for (const segment of rawPath.split('/')) {
    if (segment === '..') {
      throw new OrgBackupInvalidException(`archive contains an unsafe path: ${rawPath}`);
    }
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segments.length === 0 && DRIVE_PREFIX_PATTERN.test(segment)) {
      throw new OrgBackupInvalidException(`archive contains an unsafe path: ${rawPath}`);
    }
    segments.push(segment);
  }
  return segments;
}

function applyPaxRecord(body: Uint8Array, target: PaxAttributes): void {
  const eqIdx = body.indexOf(0x3d);
  if (eqIdx <= 0) {
    throw new OrgBackupInvalidException('archive contains a malformed PAX key/value record');
  }
  const key = utf8Decoder.decode(body.subarray(0, eqIdx));
  const valueBytes = body.subarray(eqIdx + 1);
  if (key === 'path') {
    if (valueBytes.includes(0)) {
      throw new OrgBackupInvalidException('archive PAX path contains a NUL byte');
    }
    target.path = utf8Decoder.decode(valueBytes);
    return;
  }
  if (key === 'size') {
    const sizeText = utf8Decoder.decode(valueBytes);
    if (!NON_NEG_INT_PATTERN.test(sizeText)) {
      throw new OrgBackupInvalidException('archive contains an invalid PAX size');
    }
    const parsed = Number.parseInt(sizeText, 10);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new OrgBackupInvalidException('archive contains an out-of-range PAX size');
    }
    target.size = parsed;
  }
}

function classifyEntryType(typeByte: number, rawPath: string, size: number): TarEntryKind {
  switch (typeByte) {
    case 0x78:
      return 'pax-local';
    case 0x67:
      return 'pax-global';
    case 0x4c:
      return 'gnu-longname';
    case 0x35:
      return 'dir';
    case 0x30:
      return 'file';
    case 0x00:
      return rawPath.endsWith('/') && size === 0 ? 'dir' : 'file';
    case 0x31:
      throw new OrgBackupInvalidException(`archive contains a disallowed hardlink: ${rawPath}`);
    case 0x32:
      throw new OrgBackupInvalidException(`archive contains a disallowed symlink: ${rawPath}`);
    case 0x33:
      throw new OrgBackupInvalidException(
        `archive contains a disallowed character device: ${rawPath}`,
      );
    case 0x34:
      throw new OrgBackupInvalidException(`archive contains a disallowed block device: ${rawPath}`);
    case 0x36:
      throw new OrgBackupInvalidException(`archive contains a disallowed FIFO: ${rawPath}`);
    default: {
      const label =
        typeByte >= 0x20 && typeByte <= 0x7e
          ? `'${String.fromCharCode(typeByte)}'`
          : `0x${typeByte.toString(16)}`;
      throw new OrgBackupInvalidException(
        `archive contains an unsupported entry type ${label}: ${rawPath}`,
      );
    }
  }
}

function parseUstarPath(block: Uint8Array): string {
  const name = readNullTerminatedUtf8(block.subarray(0, 100));
  const magic = readNullTerminatedUtf8(block.subarray(257, 263));
  if (!magic.startsWith('ustar')) {
    return name;
  }
  const prefix = readNullTerminatedUtf8(block.subarray(345, 500));
  return prefix.length > 0 ? `${prefix}/${name}` : name;
}

function readNullTerminatedUtf8(slice: Uint8Array): string {
  const nul = slice.indexOf(0);
  const end = nul === -1 ? slice.byteLength : nul;
  return utf8Decoder.decode(slice.subarray(0, end));
}

function parseTarSize(slice: Uint8Array): number {
  const first = slice[0] ?? 0;
  if ((first & 0x80) !== 0) {
    return parseBase256Size(slice);
  }
  const parsed = parseOctalField(slice);
  if (parsed === null || parsed < 0) {
    throw new OrgBackupInvalidException('archive contains an invalid entry size');
  }
  return parsed;
}

function parseBase256Size(slice: Uint8Array): number {
  const first = slice[0] ?? 0;
  if ((first & 0x40) !== 0) {
    throw new OrgBackupInvalidException('archive contains a negative base-256 entry size');
  }
  let value = first & 0x7f;
  for (let i = 1; i < slice.byteLength; i += 1) {
    const next = value * 256 + (slice[i] ?? 0);
    if (!Number.isSafeInteger(next)) {
      throw new OrgBackupInvalidException('archive contains an out-of-range entry size');
    }
    value = next;
  }
  return value;
}

function parseTarMode(slice: Uint8Array): number {
  const parsed = parseOctalField(slice);
  if (parsed === null) {
    return 0;
  }
  return parsed & 0o777;
}

function parseOctalField(slice: Uint8Array): number | null {
  const text = readNullTerminatedUtf8(slice).trim();
  if (text.length === 0) {
    return 0;
  }
  if (!OCTAL_PATTERN.test(text)) {
    return null;
  }
  const value = Number.parseInt(text, 8);
  return Number.isSafeInteger(value) ? value : null;
}
