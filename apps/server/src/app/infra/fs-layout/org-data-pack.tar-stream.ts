import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import {
  isZeroBlock,
  MAX_METADATA_ENTRY_BYTES,
  type NormalizedEntryPath,
  type ParsedTarHeader,
  type PaxAttributes,
  paddingForSize,
  parseGnuLongName,
  parsePaxRecords,
  parseTarHeader,
  TAR_BLOCK_SIZE,
  validateAndNormalizeEntryPath,
} from './org-data-pack.tar.ts';

export const MAX_RESTORE_FILES = 50_000;
export const MAX_RESTORE_BYTES = 512 * 1024 * 1024;

const MAX_TRAILING_EOF_BYTES = 64 * 1024;

export interface RestoreArchiveLimits {
  maxEntries: number;
  maxDecompressedBytes: number;
}

export const DEFAULT_RESTORE_ARCHIVE_LIMITS: RestoreArchiveLimits = {
  maxEntries: MAX_RESTORE_FILES,
  maxDecompressedBytes: MAX_RESTORE_BYTES,
};

export interface TarSink {
  onDir(entry: NormalizedEntryPath, mode: number): void;
  onFileStart(entry: NormalizedEntryPath, mode: number): void;
  onFileData(chunk: Uint8Array): void;
  onFileEnd(): void;
  close(): void;
}

type ParserMode = 'header' | 'meta' | 'file' | 'padding' | 'eof';

export class StreamingTarParser {
  private mode: ParserMode = 'header';
  private readonly headerBuf = new Uint8Array(TAR_BLOCK_SIZE);
  private headerFilled = 0;
  private zeroBlocks = 0;
  private trailingEofBytes = 0;

  private metaKind: 'pax-local' | 'pax-global' | 'gnu-longname' = 'pax-local';
  private metaBuf: Uint8Array | null = null;
  private metaFilled = 0;

  private fileRemaining = 0;
  private padRemaining = 0;

  private readonly paxGlobal: PaxAttributes = {};
  private pendingPaxLocal: PaxAttributes | null = null;
  private pendingGnuLongName: string | null = null;

  private entryCount = 0;
  private totalHeaders = 0;
  private totalFileBytes = 0;
  private totalStreamBytes = 0;

  private readonly seenDirs = new Set<string>();
  private readonly seenFiles = new Set<string>();

  private readonly maxHeaders: number;
  private readonly maxStreamBytes: number;

  constructor(
    private readonly destRoot: string,
    private readonly limits: RestoreArchiveLimits,
    private readonly sink: TarSink,
  ) {
    this.maxHeaders = limits.maxEntries * 4 + 64;
    this.maxStreamBytes =
      limits.maxDecompressedBytes +
      Math.min(limits.maxDecompressedBytes, limits.maxEntries * 4096) +
      65_536;
  }

  push(chunk: Uint8Array): void {
    this.totalStreamBytes += chunk.byteLength;
    if (this.totalStreamBytes > this.maxStreamBytes) {
      throw new OrgBackupInvalidException(
        `archive decompressed size exceeds ${this.limits.maxDecompressedBytes} bytes`,
      );
    }
    let offset = 0;
    while (offset < chunk.byteLength) {
      offset = this.step(chunk, offset);
    }
  }

  finish(): void {
    if (this.totalStreamBytes === 0) {
      throw new OrgBackupInvalidException('archive is empty');
    }
    if (this.mode === 'file' || this.mode === 'meta' || this.mode === 'padding') {
      throw new OrgBackupInvalidException('archive entry is truncated');
    }
    if (this.mode === 'header' && this.headerFilled > 0) {
      throw new OrgBackupInvalidException('archive tar stream is truncated');
    }
    if (this.pendingPaxLocal !== null || this.pendingGnuLongName !== null) {
      throw new OrgBackupInvalidException('archive contains trailing metadata without an entry');
    }
  }

  private step(chunk: Uint8Array, offset: number): number {
    switch (this.mode) {
      case 'header':
        return this.consumeHeader(chunk, offset);
      case 'meta':
        return this.consumeMeta(chunk, offset);
      case 'file':
        return this.consumeFile(chunk, offset);
      case 'padding':
        return this.consumePadding(chunk, offset);
      case 'eof':
        return this.consumeEof(chunk, offset);
    }
  }

  private consumeHeader(chunk: Uint8Array, offset: number): number {
    const need = TAR_BLOCK_SIZE - this.headerFilled;
    const take = Math.min(need, chunk.byteLength - offset);
    this.headerBuf.set(chunk.subarray(offset, offset + take), this.headerFilled);
    this.headerFilled += take;
    if (this.headerFilled === TAR_BLOCK_SIZE) {
      this.headerFilled = 0;
      this.handleHeaderBlock();
    }
    return offset + take;
  }

  private handleHeaderBlock(): void {
    if (isZeroBlock(this.headerBuf)) {
      this.zeroBlocks += 1;
      if (this.zeroBlocks >= 2) {
        if (this.pendingPaxLocal !== null || this.pendingGnuLongName !== null) {
          throw new OrgBackupInvalidException(
            'archive contains trailing metadata without an entry',
          );
        }
        this.mode = 'eof';
      }
      return;
    }
    if (this.zeroBlocks > 0) {
      throw new OrgBackupInvalidException('archive contains unexpected data after zero block');
    }
    this.totalHeaders += 1;
    if (this.totalHeaders > this.maxHeaders) {
      throw new OrgBackupInvalidException(
        `archive has too many entries: exceeds ${this.limits.maxEntries}`,
      );
    }
    const header = parseTarHeader(
      this.headerBuf,
      this.paxGlobal,
      this.pendingPaxLocal,
      this.pendingGnuLongName,
    );
    this.dispatchHeader(header);
  }

  private dispatchHeader(header: ParsedTarHeader): void {
    if (
      header.kind === 'pax-local' ||
      header.kind === 'pax-global' ||
      header.kind === 'gnu-longname'
    ) {
      this.beginMeta(header.kind, header.size);
      return;
    }
    this.pendingPaxLocal = null;
    this.pendingGnuLongName = null;
    const normalized = validateAndNormalizeEntryPath(header.rawPath, header.kind, this.destRoot);
    if (normalized === null) {
      if (header.size !== 0) {
        throw new OrgBackupInvalidException('archive root directory entry must have zero size');
      }
      return;
    }
    this.entryCount += 1;
    if (this.entryCount > this.limits.maxEntries) {
      throw new OrgBackupInvalidException(
        `archive has too many entries: ${this.entryCount} > ${this.limits.maxEntries}`,
      );
    }
    if (header.kind === 'dir') {
      this.handleDirEntry(normalized, header);
      return;
    }
    this.handleFileEntry(normalized, header);
  }

  private beginMeta(kind: 'pax-local' | 'pax-global' | 'gnu-longname', size: number): void {
    if (size > MAX_METADATA_ENTRY_BYTES) {
      throw new OrgBackupInvalidException('archive metadata entry exceeds size limit');
    }
    this.metaKind = kind;
    if (size === 0) {
      this.applyMeta(new Uint8Array(0));
      return;
    }
    this.metaBuf = new Uint8Array(size);
    this.metaFilled = 0;
    this.padRemaining = paddingForSize(size);
    this.mode = 'meta';
  }

  private consumeMeta(chunk: Uint8Array, offset: number): number {
    const buf = this.metaBuf;
    if (buf === null) {
      this.mode = 'header';
      return offset;
    }
    const take = Math.min(buf.byteLength - this.metaFilled, chunk.byteLength - offset);
    buf.set(chunk.subarray(offset, offset + take), this.metaFilled);
    this.metaFilled += take;
    if (this.metaFilled === buf.byteLength) {
      this.metaBuf = null;
      this.applyMeta(buf);
      this.mode = this.padRemaining > 0 ? 'padding' : 'header';
    }
    return offset + take;
  }

  private applyMeta(payload: Uint8Array): void {
    if (this.metaKind === 'gnu-longname') {
      this.pendingGnuLongName = parseGnuLongName(payload);
      return;
    }
    const parsed = parsePaxRecords(payload);
    if (this.metaKind === 'pax-global') {
      Object.assign(this.paxGlobal, parsed);
      return;
    }
    this.pendingPaxLocal = { ...this.pendingPaxLocal, ...parsed };
  }

  private handleDirEntry(normalized: NormalizedEntryPath, header: ParsedTarHeader): void {
    if (header.size !== 0) {
      throw new OrgBackupInvalidException(
        `archive directory entry must have zero size: ${normalized.relPath}`,
      );
    }
    this.recordDirPath(normalized);
    this.sink.onDir(normalized, header.mode);
  }

  private handleFileEntry(normalized: NormalizedEntryPath, header: ParsedTarHeader): void {
    this.totalFileBytes += header.size;
    if (this.totalFileBytes > this.limits.maxDecompressedBytes) {
      throw new OrgBackupInvalidException(
        `archive decompressed size exceeds ${this.limits.maxDecompressedBytes} bytes`,
      );
    }
    this.recordFilePath(normalized);
    this.sink.onFileStart(normalized, header.mode);
    if (header.size === 0) {
      this.sink.onFileEnd();
      return;
    }
    this.fileRemaining = header.size;
    this.padRemaining = paddingForSize(header.size);
    this.mode = 'file';
  }

  private consumeFile(chunk: Uint8Array, offset: number): number {
    const take = Math.min(this.fileRemaining, chunk.byteLength - offset);
    this.sink.onFileData(chunk.subarray(offset, offset + take));
    this.fileRemaining -= take;
    if (this.fileRemaining === 0) {
      this.sink.onFileEnd();
      this.mode = this.padRemaining > 0 ? 'padding' : 'header';
    }
    return offset + take;
  }

  private consumePadding(chunk: Uint8Array, offset: number): number {
    const take = Math.min(this.padRemaining, chunk.byteLength - offset);
    this.padRemaining -= take;
    if (this.padRemaining === 0) {
      this.mode = 'header';
    }
    return offset + take;
  }

  private consumeEof(chunk: Uint8Array, offset: number): number {
    const slice = chunk.subarray(offset);
    if (!isZeroBlock(slice)) {
      throw new OrgBackupInvalidException('archive contains trailing data after end-of-archive');
    }
    this.trailingEofBytes += slice.byteLength;
    if (this.trailingEofBytes > MAX_TRAILING_EOF_BYTES) {
      throw new OrgBackupInvalidException('archive exceeds maximum trailing padding size');
    }
    return chunk.byteLength;
  }

  private recordDirPath(normalized: NormalizedEntryPath): void {
    let prefix = '';
    for (const segment of normalized.segments) {
      prefix = prefix.length === 0 ? segment : `${prefix}/${segment}`;
      if (this.seenFiles.has(prefix)) {
        throw new OrgBackupInvalidException(
          `archive has conflicting file and directory path: ${normalized.relPath}`,
        );
      }
      this.seenDirs.add(prefix);
    }
  }

  private recordFilePath(normalized: NormalizedEntryPath): void {
    let prefix = '';
    for (let i = 0; i < normalized.segments.length - 1; i += 1) {
      const segment = normalized.segments[i] ?? '';
      prefix = prefix.length === 0 ? segment : `${prefix}/${segment}`;
      if (this.seenFiles.has(prefix)) {
        throw new OrgBackupInvalidException(
          `archive has conflicting file and directory path: ${normalized.relPath}`,
        );
      }
      this.seenDirs.add(prefix);
    }
    if (this.seenDirs.has(normalized.relPath)) {
      throw new OrgBackupInvalidException(
        `archive has conflicting file and directory path: ${normalized.relPath}`,
      );
    }
    this.seenFiles.add(normalized.relPath);
  }
}
