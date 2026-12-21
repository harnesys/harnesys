import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolContext } from '../../ports/tools.ts';
import { globTool } from './glob.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-glob-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function ctx(): ToolContext {
  return { cwd: root, paths: { allow: [] } };
}

describe('glob', () => {
  test('skips gitignored, blocklisted and symlinked paths but includes dotfiles', async () => {
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'ignored'), { recursive: true });
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(root, '.gitignore'), 'ignored/\nnode_modules\n');
    writeFileSync(join(root, 'src', 'a.ts'), 'a\n');
    writeFileSync(join(root, 'src', 'b.js'), 'b\n');
    writeFileSync(join(root, '.hidden.ts'), 'hidden\n');
    writeFileSync(join(root, 'ignored', 'c.ts'), 'c\n');
    writeFileSync(join(root, 'node_modules', 'pkg', 'd.ts'), 'd\n');
    symlinkSync(join(root, 'src', 'a.ts'), join(root, 'link.ts'));

    const out = (await globTool().execute({ pattern: '**/*.ts' }, ctx())) as {
      matches: string[];
    };
    expect(out.matches).toEqual(['.hidden.ts', 'src/a.ts']);
  });

  test('matches patterns relative to the requested subdirectory', async () => {
    mkdirSync(join(root, 'nested', 'deep'), { recursive: true });
    writeFileSync(join(root, 'nested', 'top.ts'), 'top\n');
    writeFileSync(join(root, 'nested', 'deep', 'leaf.ts'), 'leaf\n');
    const out = (await globTool().execute({ pattern: '*.ts', path: 'nested' }, ctx())) as {
      matches: string[];
    };
    expect(out.matches).toEqual(['nested/top.ts']);
  });
});
