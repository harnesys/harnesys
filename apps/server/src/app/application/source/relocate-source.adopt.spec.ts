import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RelocateSourceBodySchema } from '@harnesys/contracts';
import { validateFolderAdopt } from './relocate-source.adopt.ts';

describe('validateFolderAdopt', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('requires explicit confirmAdopt when no fingerprint is stored', async () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-adopt-'));
    dirs.push(root);
    writeFileSync(join(root, 'README.md'), 'hello\n');

    await expect(
      validateFolderAdopt({
        sourceId: 'source-1',
        confirmAdopt: undefined,
        storedFingerprint: null,
        newRoot: root,
      }),
    ).rejects.toThrow('folder adopt requires explicit confirmation');

    await expect(
      validateFolderAdopt({
        sourceId: 'source-1',
        confirmAdopt: true,
        storedFingerprint: null,
        newRoot: root,
      }),
    ).resolves.toBeTypeOf('string');
  });

  test('relocate request contract carries confirmAdopt', () => {
    const parsed = RelocateSourceBodySchema.parse({
      mode: 'adopt',
      destinationPath: '/srv/moved',
      hostId: '00000000-0000-4000-8000-000000000001',
      confirmAdopt: true,
    });
    expect(parsed.confirmAdopt).toBe(true);
  });
});
