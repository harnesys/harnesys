import { describe, expect, test } from 'bun:test';
import { LspQueryUseCase } from './lsp-query.use-case.ts';

function useCaseFor(worktree: Record<string, unknown> | null): LspQueryUseCase {
  return new LspQueryUseCase(
    {} as never,
    {
      findById: async () =>
        ({
          id: 'src-1',
          distribution: { kind: 'host-bound', hostId: 'host-1' },
          vcs: null,
        }) as never,
    } as never,
    { resolve: async () => ({ absoluteRoot: '/primary' }) } as never,
    { findById: async () => worktree as never } as never,
    { get: () => ({ id: 'host-1' }) } as never,
    { findById: async () => null } as never,
  );
}

describe('LspQueryUseCase worktrees', () => {
  test('resolves a ready local worktree root instead of the primary source root', async () => {
    const useCase = useCaseFor({
      id: 'wt-1',
      sourceId: 'src-1',
      hostId: 'host-1',
      state: 'ready',
      path: '/worktrees/wt-1',
    });
    expect(
      await useCase.sourceRoot({ orgId: 'org-1', sourceId: 'src-1', worktreeId: 'wt-1' }),
    ).toBe('/worktrees/wt-1');
  });

  test('rejects a worktree that belongs to another source', async () => {
    const useCase = useCaseFor({
      id: 'wt-1',
      sourceId: 'src-other',
      hostId: 'host-1',
      state: 'ready',
      path: '/worktrees/wt-1',
    });
    await expect(
      useCase.sourceRoot({ orgId: 'org-1', sourceId: 'src-1', worktreeId: 'wt-1' }),
    ).rejects.toThrow('Worktree not found: wt-1');
  });
});
