import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import type { PathFilter } from './path-blocklist.ts';
import { walkFiles } from './walk-files.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-walk-files-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('walkFiles', () => {
  test('prunes hidden directories before descending and skips symlinks', async () => {
    mkdirSync(join(root, 'visible'));
    mkdirSync(join(root, 'ignored'));
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(root, 'visible', 'file.txt'), 'visible\n');
    writeFileSync(join(root, 'ignored', 'secret.txt'), 'ignored\n');
    writeFileSync(join(root, 'node_modules', 'pkg', 'index.js'), 'blocked\n');
    symlinkSync(join(root, 'visible', 'file.txt'), join(root, 'link.txt'));

    const seen: string[] = [];
    const hiddenCalls: string[] = [];
    const hidden: PathFilter = (absolute) => {
      hiddenCalls.push(absolute);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      return relative === 'ignored' || relative === 'node_modules';
    };
    await walkFiles({
      root,
      hidden,
      onFile: (_absolute, relative) => {
        seen.push(relative);
      },
      yieldEvery: 0,
    });

    expect(seen).toEqual(['visible/file.txt']);
    expect(
      hiddenCalls.some((absolute) => absolute.startsWith(`${join(root, 'ignored')}${path.sep}`)),
    ).toBe(false);
    expect(
      hiddenCalls.some((absolute) =>
        absolute.startsWith(`${join(root, 'node_modules')}${path.sep}`),
      ),
    ).toBe(false);
  });

  test('yields a file passed directly as root', async () => {
    const file = join(root, 'single.txt');
    writeFileSync(file, 'single\n');
    const seen: string[] = [];
    await walkFiles({
      root: file,
      hidden: () => false,
      onFile: (_absolute, relative) => {
        seen.push(relative);
      },
    });
    expect(seen).toEqual(['single.txt']);
  });
});
