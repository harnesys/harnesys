import {
  chmodSync,
  closeSync,
  constants,
  createReadStream,
  fchmodSync,
  lstatSync,
  mkdirSync,
  openSync,
  writeSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Gunzip } from 'fflate';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import type { NormalizedEntryPath } from './org-data-pack.tar.ts';
import {
  DEFAULT_RESTORE_ARCHIVE_LIMITS,
  MAX_RESTORE_BYTES,
  MAX_RESTORE_FILES,
  type RestoreArchiveLimits,
  StreamingTarParser,
  type TarSink,
} from './org-data-pack.tar-stream.ts';

export {
  DEFAULT_RESTORE_ARCHIVE_LIMITS,
  MAX_RESTORE_BYTES,
  MAX_RESTORE_FILES,
  type RestoreArchiveLimits,
};

const COMPRESSED_CHUNK_BYTES = 4096;
const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;

const VALIDATE_ONLY_SINK: TarSink = {
  onDir: () => undefined,
  onFileStart: () => undefined,
  onFileData: () => undefined,
  onFileEnd: () => undefined,
  close: () => undefined,
};

class FsTarSink implements TarSink {
  private fd: number | null = null;
  private fileMode = 0o644;

  onDir(entry: NormalizedEntryPath, mode: number): void {
    const dirMode = sanitizeDirMode(mode);
    mkdirSync(entry.targetPath, { recursive: true, mode: dirMode });
    chmodSync(entry.targetPath, dirMode);
  }

  onFileStart(entry: NormalizedEntryPath, mode: number): void {
    mkdirSync(dirname(entry.targetPath), { recursive: true, mode: 0o755 });
    const fileMode = sanitizeFileMode(mode);
    this.fileMode = fileMode;
    const flags =
      constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0);
    this.fd = openSync(entry.targetPath, flags, fileMode);
  }

  onFileData(chunk: Uint8Array): void {
    if (this.fd === null || chunk.byteLength === 0) {
      return;
    }
    writeAllSync(this.fd, chunk);
  }

  onFileEnd(): void {
    if (this.fd === null) {
      return;
    }
    const fd = this.fd;
    this.fd = null;
    try {
      fchmodSync(fd, this.fileMode);
    } finally {
      closeSync(fd);
    }
  }

  close(): void {
    if (this.fd !== null) {
      const fd = this.fd;
      this.fd = null;
      try {
        closeSync(fd);
      } catch {
        // Ignore close failures during error cleanup.
      }
    }
  }
}

/**
 * Extracts a gzipped tar archive in-process with two-pass streaming:
 * pass 1 validates every entry header, path, type, count, and byte budget before
 * writing anything to disk; pass 2 streams regular files and directories into dest.
 */
export async function extractSafeTarGz(
  archivePath: string,
  dest: string,
  limits: RestoreArchiveLimits = DEFAULT_RESTORE_ARCHIVE_LIMITS,
): Promise<void> {
  const destRoot = resolve(dest);
  await streamTarGz(archivePath, destRoot, limits, VALIDATE_ONLY_SINK);
  ensureSafeDestination(destRoot);
  const sink = new FsTarSink();
  try {
    await streamTarGz(archivePath, destRoot, limits, sink);
  } finally {
    sink.close();
  }
}

async function streamTarGz(
  archivePath: string,
  destRoot: string,
  limits: RestoreArchiveLimits,
  sink: TarSink,
): Promise<void> {
  const parser = new StreamingTarParser(destRoot, limits, sink);
  const gunzip = new Gunzip((decompressed) => {
    parser.push(decompressed);
  });
  let compressedBytes = 0;
  const headerMagic = new Uint8Array(2);
  const stream = createReadStream(archivePath, { highWaterMark: COMPRESSED_CHUNK_BYTES });
  try {
    for await (const rawChunk of stream) {
      const chunk = toUint8Array(rawChunk);
      captureMagic(headerMagic, compressedBytes, chunk);
      compressedBytes += chunk.byteLength;
      if (compressedBytes >= 2 && !hasGzipMagic(headerMagic)) {
        throw new OrgBackupInvalidException('archive is not a valid gzip stream');
      }
      pushGunzip(gunzip, chunk, false);
    }
    if (compressedBytes === 0) {
      throw new OrgBackupInvalidException('archive is empty');
    }
    if (compressedBytes < 2 || !hasGzipMagic(headerMagic)) {
      throw new OrgBackupInvalidException('archive is not a valid gzip stream');
    }
    pushGunzip(gunzip, new Uint8Array(0), true);
    parser.finish();
  } finally {
    stream.destroy();
  }
}

function hasGzipMagic(magic: Uint8Array): boolean {
  return magic[0] === GZIP_MAGIC_0 && magic[1] === GZIP_MAGIC_1;
}

function pushGunzip(gunzip: Gunzip, chunk: Uint8Array, final: boolean): void {
  try {
    gunzip.push(chunk, final);
  } catch (error) {
    if (error instanceof OrgBackupInvalidException) {
      throw error;
    }
    throw new OrgBackupInvalidException('archive is not a valid gzip stream');
  }
}

function captureMagic(magic: Uint8Array, alreadyRead: number, chunk: Uint8Array): void {
  if (alreadyRead >= 2) {
    return;
  }
  for (let i = 0; i < chunk.byteLength && alreadyRead + i < 2; i += 1) {
    magic[alreadyRead + i] = chunk[i] ?? 0;
  }
}

function toUint8Array(chunk: unknown): Uint8Array {
  if (chunk instanceof Uint8Array) {
    return chunk;
  }
  if (typeof chunk === 'string') {
    return Buffer.from(chunk);
  }
  throw new OrgBackupInvalidException('archive stream produced an unexpected chunk');
}

function ensureSafeDestination(destRoot: string): void {
  mkdirSync(destRoot, { recursive: true, mode: 0o755 });
  const info = lstatSync(destRoot);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new OrgBackupInvalidException(`restore destination is not a safe directory: ${destRoot}`);
  }
}

function sanitizeDirMode(mode: number): number {
  return mode === 0 ? 0o755 : (mode & 0o777) | 0o700;
}

function sanitizeFileMode(mode: number): number {
  return mode === 0 ? 0o644 : (mode & 0o777) | 0o600;
}

function writeAllSync(fd: number, data: Uint8Array): void {
  let offset = 0;
  while (offset < data.byteLength) {
    const written = writeSync(fd, data, offset, data.byteLength - offset);
    if (written <= 0) {
      throw new OrgBackupInvalidException('failed to write extracted archive entry');
    }
    offset += written;
  }
}
