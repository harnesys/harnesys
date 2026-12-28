import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'fflate';

export interface SyntheticTarEntry {
  name: string;
  prefix?: string;
  typeflag: string;
  content?: Uint8Array;
  declaredSize?: number;
  mode?: number;
  linkname?: string;
  corruptChecksum?: boolean;
}

export const textEncoder = new TextEncoder();

export function buildTarHeader(entry: SyntheticTarEntry): Uint8Array {
  const block = new Uint8Array(512);
  writeAscii(block, 0, 100, entry.name);
  writeOctal(block, 100, 8, entry.mode ?? (entry.typeflag === '5' ? 0o755 : 0o644));
  writeOctal(block, 108, 8, 0);
  writeOctal(block, 116, 8, 0);
  const size = entry.declaredSize ?? entry.content?.byteLength ?? 0;
  writeOctal(block, 124, 12, size);
  writeOctal(block, 136, 12, 1_700_000_000);
  block.fill(0x20, 148, 156);
  block[156] = entry.typeflag.length === 0 ? 0 : entry.typeflag.charCodeAt(0);
  if (entry.linkname) {
    writeAscii(block, 157, 100, entry.linkname);
  }
  writeAscii(block, 257, 6, 'ustar\0');
  writeAscii(block, 263, 2, '00');
  if (entry.prefix) {
    writeAscii(block, 345, 155, entry.prefix);
  }
  let sum = 0;
  for (let i = 0; i < 512; i += 1) {
    sum += block[i] ?? 0;
  }
  writeOctal(block, 148, 7, entry.corruptChecksum ? sum + 1 : sum);
  block[155] = 0x20;
  return block;
}

export function buildTarStream(entries: SyntheticTarEntry[], trailingZeroBlocks = 2): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const entry of entries) {
    parts.push(buildTarHeader(entry));
    const data = entry.content;
    if (data && data.byteLength > 0) {
      parts.push(data);
      const rem = data.byteLength % 512;
      if (rem !== 0) {
        parts.push(new Uint8Array(512 - rem));
      }
    }
  }
  if (trailingZeroBlocks > 0) {
    parts.push(new Uint8Array(trailingZeroBlocks * 512));
  }
  return concatBytes(...parts);
}

export function buildPaxRecord(key: string, value: Uint8Array | string): Uint8Array {
  const valueBytes = typeof value === 'string' ? textEncoder.encode(value) : value;
  const bodyPrefix = textEncoder.encode(`${key}=`);
  const payloadLen = bodyPrefix.byteLength + valueBytes.byteLength + 1;
  let digits = 1;
  let total = payloadLen + digits + 1;
  while (String(total).length !== digits) {
    digits = String(total).length;
    total = payloadLen + digits + 1;
  }
  const lenPrefix = textEncoder.encode(`${total} `);
  const record = new Uint8Array(total);
  record.set(lenPrefix, 0);
  record.set(bodyPrefix, lenPrefix.byteLength);
  record.set(valueBytes, lenPrefix.byteLength + bodyPrefix.byteLength);
  record[total - 1] = 0x0a;
  return record;
}

export function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-archive-test-'));
  return run(dir).finally(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}

export function writeTarGz(dir: string, name: string, entries: SyntheticTarEntry[]): string {
  const path = join(dir, name);
  writeFileSync(path, gzipSync(buildTarStream(entries)));
  return path;
}

function writeAscii(target: Uint8Array, offset: number, maxLen: number, text: string): void {
  const bytes = textEncoder.encode(text);
  target.set(bytes.subarray(0, maxLen), offset);
}

function writeOctal(target: Uint8Array, offset: number, width: number, value: number): void {
  const text = value.toString(8).padStart(width - 1, '0');
  writeAscii(target, offset, width - 1, text);
  target[offset + width - 1] = 0;
}
