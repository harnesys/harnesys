import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContentPathEscapeException } from '../../domain/content/content.error.ts';
import { copyTree } from './content-copy.ts';
import { LocalContentFs } from './local-content-fs.ts';
import { importContent } from './local-content-ops.ts';

describe('copyTree & importContent symlink hardening', () => {
  const fs = new LocalContentFs();
  let sandbox: string;
  let srcDir: string;
  let destRoot: string;
  let outsideDir: string;

  beforeEach(() => {
    const base = existsSync('/tmp') ? '/tmp' : tmpdir();
    sandbox = mkdtempSync(join(base, 'harnesys-copy-guard-'));
    srcDir = join(sandbox, 'src');
    destRoot = join(sandbox, 'dest');
    outsideDir = join(sandbox, 'outside');
    mkdirSync(srcDir, { recursive: true });
    mkdirSync(destRoot, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(join(outsideDir, 'secret.txt'), 'top-secret');
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  test('copyTree blocks absolute symlink escaping allowed source root', async () => {
    writeFileSync(join(srcDir, 'hello.txt'), 'hello');
    symlinkSync(join(outsideDir, 'secret.txt'), join(srcDir, 'abs-escape'));

    await expect(copyTree(fs, srcDir, join(destRoot, 'out'))).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
    expect(existsSync(join(destRoot, 'out', 'abs-escape'))).toBe(false);
  });

  test('copyTree blocks relative symlink escaping allowed source root', async () => {
    mkdirSync(join(srcDir, 'nested'), { recursive: true });
    symlinkSync('../../outside/secret.txt', join(srcDir, 'nested', 'rel-escape'));

    await expect(copyTree(fs, srcDir, join(destRoot, 'out'))).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
    expect(existsSync(join(destRoot, 'out', 'nested', 'rel-escape'))).toBe(false);
  });

  test('copyTree blocks dangling symlink pointing outside allowed source root', async () => {
    symlinkSync(join(outsideDir, 'nonexistent-file'), join(srcDir, 'dangling-escape'));

    await expect(copyTree(fs, srcDir, join(destRoot, 'out'))).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
  });

  test('copyTree blocks symlinked directory pointing outside allowed source root', async () => {
    symlinkSync(outsideDir, join(srcDir, 'dir-escape'));

    await expect(copyTree(fs, srcDir, join(destRoot, 'out'))).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
    expect(existsSync(join(destRoot, 'out', 'dir-escape'))).toBe(false);
  });

  test('copyTree blocks symlink loops', async () => {
    symlinkSync('loop-b', join(srcDir, 'loop-a'));
    symlinkSync('loop-a', join(srcDir, 'loop-b'));

    await expect(copyTree(fs, srcDir, join(destRoot, 'out'))).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
  });

  test('copyTree allows internal relative symlinks within the copied directory', async () => {
    writeFileSync(join(srcDir, 'target.txt'), 'internal-data');
    symlinkSync('target.txt', join(srcDir, 'internal-link'));

    const outDir = join(destRoot, 'copied');
    await copyTree(fs, srcDir, outDir, { allowedSourceRoot: srcDir, destRoot });

    expect(readFileSync(join(outDir, 'target.txt'), 'utf8')).toBe('internal-data');
    expect(lstatSync(join(outDir, 'internal-link')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(outDir, 'internal-link'))).toBe('target.txt');
  });

  test('importContent removes partial output when an escaping symlink is detected', async () => {
    writeFileSync(join(srcDir, '01-good.txt'), 'good');
    symlinkSync(join(outsideDir, 'secret.txt'), join(srcDir, '99-evil'));

    await expect(importContent(fs, destRoot, srcDir, 'imported-dir')).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
    expect(existsSync(join(destRoot, 'imported-dir'))).toBe(false);
  });

  test('importContent rejects importing a directory into itself', async () => {
    const nested = join(destRoot, 'folder');
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(nested, 'file.txt'), 'x');

    await expect(importContent(fs, destRoot, nested, 'folder/sub')).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
  });
});
