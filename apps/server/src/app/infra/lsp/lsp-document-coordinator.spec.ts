import { describe, expect, test } from 'bun:test';
import { LspDocumentCoordinator } from './lsp-document-coordinator.ts';

describe('LspDocumentCoordinator', () => {
  test('applies versioned snapshots and incremental batches', async () => {
    const pushed: string[] = [];
    const coordinator = new LspDocumentCoordinator({
      pushDocument: async (_orgId, _cwd, _path, text) => {
        pushed.push(text);
      },
      refreshDiagnostics: async () => {},
    });
    try {
      const base = { cwd: '/repo', path: '/repo/src/a.ts' };
      expect(
        await coordinator.sync('org-1', { ...base, version: 1, text: 'const a = 1;' }),
      ).toEqual({ needSnapshot: false });
      expect(
        await coordinator.sync('org-1', {
          ...base,
          version: 2,
          baseVersion: 1,
          changes: [
            {
              range: {
                start: { line: 0, character: 10 },
                end: { line: 0, character: 11 },
              },
              text: '2',
            },
          ],
        }),
      ).toEqual({ needSnapshot: false });
      expect(coordinator.effectiveText('org-1', base.cwd, base.path, undefined)).toBe(
        'const a = 2;',
      );
      expect(pushed).toEqual(['const a = 1;', 'const a = 2;']);
    } finally {
      coordinator.dispose();
    }
  });

  test('asks for a snapshot when the client base version is stale', async () => {
    const coordinator = new LspDocumentCoordinator({
      pushDocument: async () => {},
      refreshDiagnostics: async () => {},
    });
    try {
      const base = { cwd: '/repo', path: '/repo/src/a.ts' };
      await coordinator.sync('org-1', { ...base, version: 5, text: 'x' });
      expect(
        await coordinator.sync('org-1', {
          ...base,
          version: 6,
          baseVersion: 4,
          changes: [{ text: 'y' }],
        }),
      ).toEqual({ needSnapshot: true });
      expect(
        await coordinator.sync('org-1', { ...base, version: 7, baseVersion: 5, changes: [] }),
      ).toEqual({ needSnapshot: false });
      expect(coordinator.effectiveText('org-1', base.cwd, base.path, undefined)).toBe('x');
    } finally {
      coordinator.dispose();
    }
  });

  test('coalesces rapid edits into one diagnostics refresh with the latest text', async () => {
    const refreshed: string[] = [];
    const coordinator = new LspDocumentCoordinator({
      pushDocument: async () => {},
      refreshDiagnostics: async (_orgId, _cwd, _path, text) => {
        refreshed.push(text);
      },
    });
    try {
      const base = { cwd: '/repo', path: '/repo/src/a.ts' };
      await coordinator.sync('org-1', { ...base, version: 1, text: 'a' });
      await coordinator.sync('org-1', {
        ...base,
        version: 2,
        baseVersion: 1,
        changes: [
          {
            range: { start: { line: 0, character: 1 }, end: { line: 0, character: 1 } },
            text: 'b',
          },
        ],
      });
      await coordinator.sync('org-1', {
        ...base,
        version: 3,
        baseVersion: 2,
        changes: [
          {
            range: { start: { line: 0, character: 2 }, end: { line: 0, character: 2 } },
            text: 'c',
          },
        ],
      });
      await new Promise((resolve) => setTimeout(resolve, 260));
      expect(refreshed).toEqual(['abc']);
    } finally {
      coordinator.dispose();
    }
  });
});
