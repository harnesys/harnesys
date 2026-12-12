import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolContext } from '../../ports/tools.ts';
import { readFileTool } from './read-file.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-read-file-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function ctx(): ToolContext {
  return { cwd: root, paths: { allow: [] } };
}

describe('read_file', () => {
  test('offset past the end of a non-empty file is an error', async () => {
    writeFileSync(join(root, 'lines.txt'), 'one\ntwo\n');
    const def = readFileTool();
    await expect(def.execute({ path: 'lines.txt', offset: 999, limit: 10 }, ctx())).rejects.toThrow(
      'offset 999 is past the end of the file: lines.txt has 2 lines',
    );
  });

  test('empty file with any offset returns empty content', async () => {
    writeFileSync(join(root, 'empty.txt'), '');
    const def = readFileTool();
    await expect(def.execute({ path: 'empty.txt', offset: 5, limit: 10 }, ctx())).resolves.toEqual(
      expect.objectContaining({ content: '', totalLines: 0 }),
    );
  });

  test('keeps a leading UTF-8 BOM as part of line 1', async () => {
    writeFileSync(
      join(root, 'bom.txt'),
      new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from('BOM starts here\n')]),
    );
    const def = readFileTool();
    const out = (await def.execute({ path: 'bom.txt' }, ctx())) as { content: string };
    expect(out.content).toContain('1: ﻿BOM starts here');
  });

  test('clips lines longer than 2000 chars and reports truncated', async () => {
    writeFileSync(join(root, 'long.txt'), `${'x'.repeat(6000)} tail\n`);
    const def = readFileTool();
    const out = (await def.execute({ path: 'long.txt' }, ctx())) as {
      content: string;
      truncated: boolean;
      totalLines: number;
    };
    expect(out.totalLines).toBe(1);
    expect(out.truncated).toBe(true);
    expect(out.content.length).toBeLessThanOrEqual(2030);
    expect(out.content.endsWith('… (line clipped)')).toBe(true);
  });

  test('hides the trailing CR of CRLF lines', async () => {
    writeFileSync(join(root, 'crlf.txt'), 'alpha\r\nbeta\r\nlast\r');
    const def = readFileTool();
    const out = (await def.execute({ path: 'crlf.txt' }, ctx())) as {
      content: string;
      truncated: boolean;
    };
    expect(out.content).toBe('1: alpha\n2: beta\n3: last');
    expect(out.truncated).toBe(false);
  });

  test('reads .env without a hard block and masks secret values', async () => {
    writeFileSync(
      join(root, '.env'),
      'API_KEY=sk-live-1234567890\nPORT=3000\nDB_PASSWORD=hunter2\nDATABASE_URL=postgres://app:pw@db:5432/app\n',
    );
    const def = readFileTool();
    const out = (await def.execute({ path: '.env' }, ctx())) as { content: string };
    expect(out.content).toBe(
      '1: API_KEY=[REDACTED]\n2: PORT=3000\n3: DB_PASSWORD=[REDACTED]\n4: DATABASE_URL=[REDACTED]',
    );
  });

  test('masks credential files line by line', async () => {
    writeFileSync(
      join(root, 'id_rsa'),
      '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----',
    );
    const def = readFileTool();
    const out = (await def.execute({ path: 'id_rsa' }, ctx())) as { content: string };
    expect(out.content).toBe('1: [REDACTED]\n2: [REDACTED]\n3: [REDACTED]');
  });

  test('still refuses vcs internals', async () => {
    writeFileSync(join(root, '.git'), '');
    const def = readFileTool();
    await expect(def.execute({ path: '.git' }, ctx())).rejects.toThrow('Path is blocked (.git)');
  });
});
