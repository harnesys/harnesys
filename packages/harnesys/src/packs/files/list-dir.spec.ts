import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolContext } from '../../ports/tools.ts';
import { listDirTool } from './list-dir.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-list-dir-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function ctx(): ToolContext {
  return { cwd: root, paths: { allow: [] } };
}

describe('list_dir', () => {
  test('lists files, directories and symlinks without following them', async () => {
    writeFileSync(join(root, 'file.txt'), 'x\n');
    mkdirSync(join(root, 'sub'), { recursive: true });
    writeFileSync(join(root, 'sub', 'deep.txt'), 'y\n');
    symlinkSync(join(root, 'file.txt'), join(root, 'link.txt'));
    symlinkSync(join(root, 'sub'), join(root, 'linkdir'));
    const def = listDirTool();
    const out = (await def.execute({ path: '.', depth: 2 }, ctx())) as {
      entries: Array<{ name: string; type: string; size: number | null }>;
    };
    const byName = new Map(out.entries.map((entry) => [entry.name, entry]));
    expect(byName.get('file.txt')).toMatchObject({ type: 'file', size: 2 });
    expect(byName.get('sub')).toMatchObject({ type: 'dir', size: null });
    expect(byName.get('sub/deep.txt')).toMatchObject({ type: 'file' });
    expect(byName.get('link.txt')).toMatchObject({ type: 'symlink' });
    expect(byName.get('linkdir')).toMatchObject({ type: 'symlink' });
    expect(out.entries.some((entry) => entry.name.startsWith('linkdir/'))).toBe(false);
  });
});
