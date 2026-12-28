import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalContentFs } from './local-content-fs.ts';
import { downloadLocalDirectory } from './local-content-ops.ts';

const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

describe('downloadLocalDirectory zipDirectory hardening', () => {
  const fs = new LocalContentFs();

  test('stores symlinks without dereferencing external host files (-y)', async () => {
    const outside = tempDir('harnesys-zip-outside-');
    const secretFile = join(outside, 'secret.txt');
    const secretMarker = 'TOP_SECRET_HOST_CONTENT_DO_NOT_EXFILTRATE';
    writeFileSync(secretFile, secretMarker);

    const root = tempDir('harnesys-zip-root-');
    const targetDir = join(root, 'repo');
    mkdirSync(targetDir);
    writeFileSync(join(targetDir, 'ok.txt'), 'normal');
    symlinkSync(secretFile, join(targetDir, 'leak.txt'));

    const archive = await downloadLocalDirectory(fs, root, 'repo');
    expect(archive.name).toBe('repo.zip');
    const rawZipText = new TextDecoder('latin1').decode(archive.bytes);
    expect(rawZipText).not.toContain(secretMarker);

    const zipPath = join(outside, 'out.zip');
    writeFileSync(zipPath, archive.bytes);
    const listProc = Bun.spawnSync(['zipinfo', '-l', zipPath]);
    expect(listProc.exitCode).toBe(0);
    expect(listProc.stdout.toString()).toMatch(/lrwx.*repo\/leak\.txt/);
  });

  test('handles directory names starting with a dash without zip flag injection (--)', async () => {
    const root = tempDir('harnesys-zip-dash-');
    const dashDir = join(root, '-weird');
    mkdirSync(dashDir);
    writeFileSync(join(dashDir, 'file.txt'), 'hello');

    const archive = await downloadLocalDirectory(fs, root, '-weird');
    expect(archive.name).toBe('-weird.zip');
    expect(archive.bytes.byteLength).toBeGreaterThan(0);
  });
});
