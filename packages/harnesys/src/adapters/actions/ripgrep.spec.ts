import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { resolveBundledRipgrep, ripgrepPlatformKey } from './ripgrep-binary.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-ripgrep-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('resolveBundledRipgrep', () => {
  test('prefers the explicit HARNESYS_RIPGREP_BIN path', () => {
    const bin = join(root, 'custom-rg');
    writeFileSync(bin, '#!/bin/sh\n');
    expect(resolveBundledRipgrep({ HARNESYS_RIPGREP_BIN: bin })).toBe(resolve(bin));
  });

  test('finds the target binary inside bundled assets', () => {
    const key = ripgrepPlatformKey();
    if (key === null) {
      return;
    }
    const binary = process.platform === 'win32' ? 'rg.exe' : 'rg';
    const assets = join(root, 'assets');
    const bin = join(assets, 'bin', key, binary);
    mkdirSync(join(assets, 'bin', key), { recursive: true });
    writeFileSync(bin, '#!/bin/sh\n');
    expect(resolveBundledRipgrep({ HARNESYS_BUNDLED_ASSETS: assets })).toBe(resolve(bin));
  });

  test('returns null when no bundled binary exists', () => {
    const assets = join(root, 'empty-assets');
    mkdirSync(assets, { recursive: true });
    expect(resolveBundledRipgrep({ HARNESYS_BUNDLED_ASSETS: assets })).toBeNull();
  });
});
