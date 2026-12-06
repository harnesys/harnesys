import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listTreeAt } from './content-tree.ts';
import { LocalContentFs } from './local-content-fs.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-tree-')));

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

test('skips an unresolvable symlink loop instead of failing the whole tree', async () => {
  mkdirSync(join(root, 'sub'));
  writeFileSync(join(root, 'ok.txt'), 'ok');
  symlinkSync('cycle-b.txt', join(root, 'cycle-a.txt'));
  symlinkSync('cycle-a.txt', join(root, 'cycle-b.txt'));
  symlinkSync('..', join(root, 'sub', 'up'));

  const result = await listTreeAt(new LocalContentFs(), root, '');
  const paths = result.entries.map((entry) => entry.path);

  expect(paths).toContain('ok.txt');
  expect(paths).toContain('sub');
  expect(paths).toContain('sub/up');
  expect(paths).not.toContain('cycle-a.txt');
  expect(paths).not.toContain('sub/up/sub');
});
