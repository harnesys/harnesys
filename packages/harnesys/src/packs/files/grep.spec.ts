import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolContext } from '../../ports/tools.ts';
import { grepTool } from './grep.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-grep-'));
});

afterAll(() => {
  try {
    chmodSync(join(root, 'locked.txt'), 0o644);
  } catch {}
  rmSync(root, { recursive: true, force: true });
});

function ctx(): ToolContext {
  return { cwd: root, paths: { allow: [] } };
}

describe('grep unreadable files', () => {
  test('returns partial matches with the failure reason instead of dying', async () => {
    if (Bun.which('rg') === null) {
      return;
    }
    writeFileSync(join(root, 'a.txt'), 'needle alpha\n');
    writeFileSync(join(root, 'b.txt'), 'needle beta\n');
    writeFileSync(join(root, 'locked.txt'), 'needle locked\n');
    chmodSync(join(root, 'locked.txt'), 0o000);
    const def = grepTool();
    const out = (await def.execute({ pattern: 'needle', path: root }, ctx())) as {
      matches: Array<{ file: string }>;
      errors?: string[];
    };
    expect([...out.matches.map((m) => m.file)].sort()).toEqual(['a.txt', 'b.txt']);
    expect(out.errors?.[0]).toContain('Permission denied');
  });

  test('clips a 4000-char match line with an explicit marker and truncated', async () => {
    writeFileSync(join(root, 'long.txt'), `first\n${'q'.repeat(4000)}ENDTOKEN\n`);
    const def = grepTool();
    const out = (await def.execute({ pattern: 'ENDTOKEN', path: root }, ctx())) as {
      matches: Array<{ file: string; line: number; text: string }>;
      truncated: boolean;
    };
    expect(out.matches).toHaveLength(1);
    expect(out.matches[0]?.line).toBe(2);
    expect(out.matches[0]?.text.length).toBeLessThanOrEqual(2030);
    expect(out.matches[0]?.text.endsWith('… (line clipped)')).toBe(true);
    expect(out.truncated).toBe(true);
  });
});
