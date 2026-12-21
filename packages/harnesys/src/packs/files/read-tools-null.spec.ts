import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolContext } from '../../ports/tools.ts';
import { extractFileTextTool } from './extract-file-text.ts';
import { globTool } from './glob.ts';
import { grepTool } from './grep.ts';
import { listDirTool } from './list-dir.ts';
import { readFileTool } from './read-file.ts';
import { readImageTool } from './read-image.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-read-tools-null-'));
  mkdirSync(join(root, 'thread'), { recursive: true });
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function ctx(): ToolContext {
  return { cwd: root, paths: { allow: [], threadDir: join(root, 'thread') } };
}

describe('file reading tools never resolve null', () => {
  test('successful reads return objects', async () => {
    writeFileSync(join(root, 'note.txt'), 'hello\n');
    const result = await readFileTool().execute({ path: 'note.txt' }, ctx());
    expect(result).not.toBeNull();
    expect(result).not.toBeUndefined();
    expect(result).toMatchObject({ content: '1: hello', totalLines: 1 });
  });

  test('missing files and directories reject with explicit errors', async () => {
    await expect(readFileTool().execute({ path: 'missing.txt' }, ctx())).rejects.toThrow(
      'File not found: missing.txt',
    );
    await expect(listDirTool().execute({ path: 'missing-dir' }, ctx())).rejects.toThrow(
      'Directory not found: missing-dir',
    );
    await expect(grepTool().execute({ pattern: 'x', path: 'missing.txt' }, ctx())).rejects.toThrow(
      'Path not found: missing.txt',
    );
    await expect(extractFileTextTool().execute({ path: 'missing.pdf' }, ctx())).rejects.toThrow(
      'File not found: missing.pdf',
    );
    await expect(readImageTool().execute({ path: 'missing.png' }, ctx())).rejects.toThrow(
      'File not found: missing.png',
    );
  });

  test('glob returns an object with an empty match list for a missing directory', async () => {
    const result = await globTool().execute({ pattern: '**/*.ts', path: 'missing-dir' }, ctx());
    expect(result).not.toBeNull();
    expect(result).toMatchObject({ matches: [] });
  });
});
