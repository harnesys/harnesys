import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'fflate';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { OrgBackupArchiveAdapter } from './org-backup-archive.adapter.ts';
import { extractArchive } from './org-data-pack.fs.ts';
import {
  buildPaxRecord,
  buildTarHeader,
  concatBytes,
  type SyntheticTarEntry,
  textEncoder,
  withTempDir,
  writeTarGz,
} from './org-data-pack.tar.fixture.ts';

describe('extractArchive safe in-process tar.gz extraction', () => {
  test('rejects symlink-chain archive before writing anything to dest or outside dest', async () => {
    await withTempDir(async (dir) => {
      const outside = join(dir, 'outside');
      const dest = join(dir, 'dest');
      mkdirSync(outside);
      mkdirSync(dest);
      const archive = writeTarGz(dir, 'symlink-chain.tgz', [
        { name: 'before.txt', typeflag: '0', content: textEncoder.encode('should-not-exist') },
        { name: 'escape', typeflag: '2', linkname: outside },
        { name: 'escape/pwned.txt', typeflag: '0', content: textEncoder.encode('compromised') },
      ]);
      await expect(extractArchive(archive, dest)).rejects.toBeInstanceOf(OrgBackupInvalidException);
      expect(existsSync(join(outside, 'pwned.txt'))).toBe(false);
      expect(readdirSync(dest)).toEqual([]);
    });
  });

  test('rejects hardlinks, FIFOs, char devices, block devices, and unknown entry types', async () => {
    await withTempDir(async (dir) => {
      const cases: Array<{ label: string; entry: SyntheticTarEntry }> = [
        { label: 'hardlink', entry: { name: 'hard', typeflag: '1', linkname: '/etc/passwd' } },
        { label: 'char-device', entry: { name: 'cdev', typeflag: '3' } },
        { label: 'block-device', entry: { name: 'bdev', typeflag: '4' } },
        { label: 'fifo', entry: { name: 'pipe', typeflag: '6' } },
        {
          label: 'gnu-longlink',
          entry: {
            name: '././@LongLink',
            typeflag: 'K',
            content: textEncoder.encode('/etc/passwd\0'),
          },
        },
        { label: 'unknown-type', entry: { name: 'weird', typeflag: '7' } },
      ];
      for (const item of cases) {
        const dest = join(dir, `dest-${item.label}`);
        mkdirSync(dest);
        const archive = writeTarGz(dir, `${item.label}.tgz`, [
          { name: 'ok.txt', typeflag: '0', content: textEncoder.encode('ok') },
          item.entry,
        ]);
        await expect(extractArchive(archive, dest)).rejects.toBeInstanceOf(
          OrgBackupInvalidException,
        );
        expect(readdirSync(dest)).toEqual([]);
      }
    });
  });

  test('rejects path traversal, absolute paths, backslashes, drives, and NUL bytes', async () => {
    await withTempDir(async (dir) => {
      const badPaths = [
        '../escape.txt',
        'a/b/../../../escape.txt',
        '/etc/passwd',
        'nested\\..\\escape.txt',
        'C:/Windows/win.ini',
        './D:/secret.txt',
      ];
      for (let i = 0; i < badPaths.length; i += 1) {
        const dest = join(dir, `dest-bad-${i}`);
        mkdirSync(dest);
        const archive = writeTarGz(dir, `bad-${i}.tgz`, [
          { name: badPaths[i] ?? '../x', typeflag: '0', content: textEncoder.encode('x') },
        ]);
        await expect(extractArchive(archive, dest)).rejects.toBeInstanceOf(
          OrgBackupInvalidException,
        );
        expect(readdirSync(dest)).toEqual([]);
      }

      const paxNulDest = join(dir, 'dest-pax-nul');
      mkdirSync(paxNulDest);
      const paxNul = buildPaxRecord(
        'path',
        concatBytes(textEncoder.encode('a'), new Uint8Array([0]), textEncoder.encode('b.txt')),
      );
      const paxNulArchive = writeTarGz(dir, 'pax-nul.tgz', [
        { name: 'PaxHeader/a', typeflag: 'x', content: paxNul },
        { name: 'a', typeflag: '0', content: textEncoder.encode('data') },
      ]);
      await expect(extractArchive(paxNulArchive, paxNulDest)).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );
      expect(readdirSync(paxNulDest)).toEqual([]);

      const gnuTraversalDest = join(dir, 'dest-gnu-traversal');
      mkdirSync(gnuTraversalDest);
      const gnuArchive = writeTarGz(dir, 'gnu-traversal.tgz', [
        {
          name: '././@LongLink',
          typeflag: 'L',
          content: textEncoder.encode('safe/../../escape.txt\0'),
        },
        { name: 'truncated', typeflag: '0', content: textEncoder.encode('data') },
      ]);
      await expect(extractArchive(gnuArchive, gnuTraversalDest)).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );
      expect(readdirSync(gnuTraversalDest)).toEqual([]);
    });
  });

  test('rejects gzip bombs, oversized payloads, and excessive entry counts cleanly', async () => {
    await withTempDir(async (dir) => {
      // Zero-byte gzip bomb: 4 MiB of zeroes compresses to ~4 KiB.
      const zeroBombPath = join(dir, 'zero-bomb.tgz');
      writeFileSync(zeroBombPath, gzipSync(new Uint8Array(4 * 1024 * 1024)));
      const zeroDest = join(dir, 'dest-zero-bomb');
      mkdirSync(zeroDest);
      await expect(
        extractArchive(zeroBombPath, zeroDest, { maxEntries: 100, maxDecompressedBytes: 32_768 }),
      ).rejects.toBeInstanceOf(OrgBackupInvalidException);
      expect(readdirSync(zeroDest)).toEqual([]);

      // Oversized regular file payload exceeding maxDecompressedBytes.
      const bigDest = join(dir, 'dest-big');
      mkdirSync(bigDest);
      const bigArchive = writeTarGz(dir, 'big.tgz', [
        { name: 'small.txt', typeflag: '0', content: textEncoder.encode('ok') },
        { name: 'huge.bin', typeflag: '0', content: new Uint8Array(4096) },
      ]);
      await expect(
        extractArchive(bigArchive, bigDest, { maxEntries: 100, maxDecompressedBytes: 2048 }),
      ).rejects.toBeInstanceOf(OrgBackupInvalidException);
      expect(readdirSync(bigDest)).toEqual([]);

      // Entry count exceeding maxEntries.
      const countDest = join(dir, 'dest-count');
      mkdirSync(countDest);
      const manyEntries: SyntheticTarEntry[] = [];
      for (let i = 0; i < 6; i += 1) {
        manyEntries.push({
          name: `file-${i}.txt`,
          typeflag: '0',
          content: textEncoder.encode(`v-${i}`),
        });
      }
      const countArchive = writeTarGz(dir, 'many.tgz', manyEntries);
      await expect(
        extractArchive(countArchive, countDest, {
          maxEntries: 5,
          maxDecompressedBytes: 1024 * 1024,
        }),
      ).rejects.toBeInstanceOf(OrgBackupInvalidException);
      expect(readdirSync(countDest)).toEqual([]);
    });
  });

  test('rejects empty, non-gzip, corrupted checksum, truncated, and conflicting archives', async () => {
    await withTempDir(async (dir) => {
      const emptyPath = join(dir, 'empty.tgz');
      writeFileSync(emptyPath, new Uint8Array(0));
      await expect(extractArchive(emptyPath, join(dir, 'd1'))).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );

      const garbagePath = join(dir, 'garbage.tgz');
      writeFileSync(garbagePath, 'not a gzip stream');
      await expect(extractArchive(garbagePath, join(dir, 'd2'))).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );

      const badChecksum = writeTarGz(dir, 'bad-checksum.tgz', [
        { name: 'a.txt', typeflag: '0', content: textEncoder.encode('hi'), corruptChecksum: true },
      ]);
      await expect(extractArchive(badChecksum, join(dir, 'd3'))).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );

      const truncatedTar = buildTarHeader({ name: 'cut.txt', typeflag: '0', declaredSize: 1000 });
      const truncatedPath = join(dir, 'truncated.tgz');
      writeFileSync(truncatedPath, gzipSync(truncatedTar));
      await expect(extractArchive(truncatedPath, join(dir, 'd4'))).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );

      const conflictDest = join(dir, 'd5');
      mkdirSync(conflictDest);
      const conflictArchive = writeTarGz(dir, 'conflict.tgz', [
        { name: 'same', typeflag: '0', content: textEncoder.encode('file') },
        { name: 'same/nested.txt', typeflag: '0', content: textEncoder.encode('nested') },
      ]);
      await expect(extractArchive(conflictArchive, conflictDest)).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );
      expect(readdirSync(conflictDest)).toEqual([]);
    });
  });

  test('extracts USTAR prefix, PAX x/g headers with binary xattrs, GNU LongName, and strips setuid', async () => {
    await withTempDir(async (dir) => {
      const dest = join(dir, 'dest');
      mkdirSync(dest);
      const ustarPrefix = 'u'.repeat(70);
      const ustarName = 'n'.repeat(60);
      const paxLongPath = `./${'p'.repeat(90)}/привет-🚀-${'x'.repeat(60)}.txt`;
      const gnuLongPath = `${'g'.repeat(90)}/${'l'.repeat(80)}.bin`;
      const paxPayload = concatBytes(
        buildPaxRecord('path', paxLongPath),
        buildPaxRecord('SCHILY.xattr.com.apple.provenance', new Uint8Array([1, 2, 0, 255, 16])),
      );
      const binaryBytes = new Uint8Array(256);
      for (let i = 0; i < 256; i += 1) {
        binaryBytes[i] = i;
      }
      const archive = writeTarGz(dir, 'valid.tgz', [
        { name: './', typeflag: '5', mode: 0o755 },
        {
          name: 'pax_global_header',
          typeflag: 'g',
          content: buildPaxRecord('comment', 'backup-meta'),
        },
        { name: 'bin/', typeflag: '5', mode: 0o555 },
        {
          name: 'bin/run.sh',
          typeflag: '\0',
          mode: 0o4755,
          content: textEncoder.encode('#!/bin/sh\necho ok\n'),
        },
        {
          name: ustarName,
          prefix: ustarPrefix,
          typeflag: '0',
          content: textEncoder.encode('ustar-ok'),
        },
        { name: 'PaxHeader/long', typeflag: 'x', content: paxPayload },
        { name: 'fallback', typeflag: '0', content: textEncoder.encode('pax-utf8-ok') },
        { name: '././@LongLink', typeflag: 'L', content: textEncoder.encode(`${gnuLongPath}\0`) },
        { name: 'short', typeflag: '0', content: binaryBytes },
      ]);

      await extractArchive(archive, dest);

      const scriptPath = join(dest, 'bin/run.sh');
      expect(readFileSync(scriptPath, 'utf8')).toBe('#!/bin/sh\necho ok\n');
      const scriptMode = statSync(scriptPath).mode & 0o7777;
      expect(scriptMode & 0o7000).toBe(0);
      expect(scriptMode & 0o100).toBe(0o100);
      expect(readFileSync(join(dest, ustarPrefix, ustarName), 'utf8')).toBe('ustar-ok');
      expect(readFileSync(join(dest, paxLongPath.slice(2)), 'utf8')).toBe('pax-utf8-ok');
      expect(new Uint8Array(readFileSync(join(dest, gnuLongPath)))).toEqual(binaryBytes);
    });
  });

  test('OrgBackupArchiveAdapter.extract uses safe in-process extraction and blocks symlinks', async () => {
    await withTempDir(async (dir) => {
      const outside = join(dir, 'outside');
      const dest = join(dir, 'dest');
      mkdirSync(outside);
      mkdirSync(dest);
      const adapter = new OrgBackupArchiveAdapter();
      const malicious = writeTarGz(dir, 'outer-malicious.tar.gz', [
        { name: 'escape', typeflag: '2', linkname: outside },
        { name: 'escape/pwned.txt', typeflag: '0', content: textEncoder.encode('bad') },
      ]);
      await expect(adapter.extract(malicious, dest)).rejects.toBeInstanceOf(
        OrgBackupInvalidException,
      );
      expect(existsSync(join(outside, 'pwned.txt'))).toBe(false);
      expect(readdirSync(dest)).toEqual([]);

      const stage = join(dir, 'stage');
      mkdirSync(stage);
      writeFileSync(join(stage, 'manifest.json'), '{"ok":true}');
      const cleanArchive = join(dir, 'clean.tar.gz');
      await adapter.create(['manifest.json'], stage, cleanArchive);
      await adapter.extract(cleanArchive, dest);
      expect(readFileSync(join(dest, 'manifest.json'), 'utf8')).toBe('{"ok":true}');
    });
  });
});
