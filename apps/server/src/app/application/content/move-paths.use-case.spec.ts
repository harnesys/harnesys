import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContentNotFoundException } from '../../domain/content/content.error.ts';
import type { OrgContentPort } from '../../domain/content/org-content.port.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import { SourceWatchEventsPort } from '../../domain/source/source-watch-events.port.ts';
import { LocalContentFs } from '../../infra/content/local-content-fs.ts';
import { ContentTreeCache } from './content-tree-cache.ts';
import { MovePathsUseCase } from './move-paths.use-case.ts';

const ORG_ID = 'org-1';
const SOURCE_ID = 'src-1';

class StubSourceWatchEvents extends SourceWatchEventsPort {
  publish(): void {}
  subscribe(): () => void {
    return () => undefined;
  }
}

class StubMaterializationEvents extends MaterializationEventsPort {
  emit(): void {}
  subscribe(): () => void {
    return () => undefined;
  }
}

const treeCache = new ContentTreeCache(
  new StubSourceWatchEvents(),
  new StubMaterializationEvents(),
);

function createPort(root: string, failFrom?: string): OrgContentPort {
  const fs = new LocalContentFs();
  const partial: Pick<OrgContentPort, 'stat' | 'move' | 'remove'> = {
    async stat(_orgId, _sourceId, relPath) {
      const st = await fs.stat(join(root, relPath));
      if (st === null) {
        throw new ContentNotFoundException(relPath);
      }
      return {
        path: relPath,
        type: st.type === 'dir' ? 'dir' : 'file',
        size: st.size,
        mtime: new Date(st.mtimeMs).toISOString(),
        etag: '"test"',
      };
    },
    async move(_orgId, _sourceId, fromRel, toRel) {
      if (fromRel === failFrom) {
        throw new Error('simulated move failure');
      }
      await fs.rename(join(root, fromRel), join(root, toRel));
    },
    async remove(_orgId, _sourceId, relPath) {
      await fs.remove(join(root, relPath), { recursive: true });
    },
  };
  return partial as OrgContentPort;
}

describe('MovePathsUseCase overwrite', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'harnesys-move-paths-'));
    writeFileSync(join(root, 'a.txt'), 'new');
    writeFileSync(join(root, 'b.txt'), 'old');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test('rejects an existing destination without overwrite', async () => {
    const useCase = new MovePathsUseCase(createPort(root), treeCache);
    await expect(
      useCase.execute({
        orgId: ORG_ID,
        sourceId: SOURCE_ID,
        items: [{ from: 'a.txt', to: 'b.txt' }],
      }),
    ).rejects.toThrow('Destination already exists: b.txt');
    expect(readFileSync(join(root, 'a.txt'), 'utf8')).toBe('new');
    expect(readFileSync(join(root, 'b.txt'), 'utf8')).toBe('old');
  });

  test('replaces the existing destination and removes the backup', async () => {
    const useCase = new MovePathsUseCase(createPort(root), treeCache);
    await useCase.execute({
      orgId: ORG_ID,
      sourceId: SOURCE_ID,
      items: [{ from: 'a.txt', to: 'b.txt' }],
      overwrite: true,
    });
    expect(existsSync(join(root, 'a.txt'))).toBe(false);
    expect(readFileSync(join(root, 'b.txt'), 'utf8')).toBe('new');
    expect(readdirSync(root)).toEqual(['b.txt']);
  });

  test('restores replaced destinations when a later item fails', async () => {
    writeFileSync(join(root, 'c.txt'), 'other');
    const useCase = new MovePathsUseCase(createPort(root, 'c.txt'), treeCache);
    await expect(
      useCase.execute({
        orgId: ORG_ID,
        sourceId: SOURCE_ID,
        items: [
          { from: 'a.txt', to: 'b.txt' },
          { from: 'c.txt', to: 'd.txt' },
        ],
        overwrite: true,
      }),
    ).rejects.toThrow('Failed to move c.txt');
    expect(readFileSync(join(root, 'a.txt'), 'utf8')).toBe('new');
    expect(readFileSync(join(root, 'b.txt'), 'utf8')).toBe('old');
    expect(readFileSync(join(root, 'c.txt'), 'utf8')).toBe('other');
    expect(existsSync(join(root, 'd.txt'))).toBe(false);
    expect(readdirSync(root).sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
  });
});
