import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadGitignore } from './gitignore.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-gitignore-'));
  writeFileSync(
    join(root, '.gitignore'),
    ['node_modules', 'dist/', '/root-only', '*.log', '!keep.log'].join('\n'),
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('loadGitignore', () => {
  test('matches directory names at any depth', async () => {
    const ignore = await loadGitignore(root);
    expect(ignore.ignores(join(root, 'node_modules', 'a.js'))).toBe(true);
    expect(ignore.ignores(join(root, 'packages', 'x', 'node_modules', 'a.js'))).toBe(true);
    expect(ignore.ignores(join(root, 'dist', 'a.js'))).toBe(true);
    expect(ignore.ignores(join(root, 'sub', 'dist', 'a.js'))).toBe(true);
  });

  test('honors rooted patterns and negations', async () => {
    const ignore = await loadGitignore(root);
    expect(ignore.ignores(join(root, 'root-only'))).toBe(true);
    expect(ignore.ignores(join(root, 'sub', 'root-only'))).toBe(false);
    expect(ignore.ignores(join(root, 'debug.log'))).toBe(true);
    expect(ignore.ignores(join(root, 'keep.log'))).toBe(false);
    expect(ignore.ignores(join(root, 'src', 'index.ts'))).toBe(false);
  });
});
