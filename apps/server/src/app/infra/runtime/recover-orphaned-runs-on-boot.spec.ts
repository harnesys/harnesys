import { expect, test } from 'bun:test';
import { recoverOrphanedRunsOnBoot } from './recover-orphaned-runs-on-boot.ts';

test('boot recovery opens only orgs with active runs', async () => {
  const ensured: string[] = [];
  const warnings: unknown[] = [];
  await recoverOrphanedRunsOnBoot({
    orgs: {
      list: () => [
        { orgId: 'org-a', name: 'A', description: '', role: 'relay' as const },
        { orgId: 'org-b', name: 'B', description: '', role: 'relay' as const },
      ],
    },
    threads: {
      listActiveRuns: async (orgId: string) =>
        orgId === 'org-a'
          ? [{ runId: 'run-1', threadId: 'thread-1', status: 'running' as const }]
          : [],
    },
    ensureRuntime: async (orgId) => {
      ensured.push(orgId);
    },
    logger: {
      warn: (...args: unknown[]) => {
        warnings.push(args);
      },
    },
  });
  expect(ensured).toEqual(['org-a']);
  expect(warnings).toEqual([]);
});

test('boot recovery keeps going when one org fails', async () => {
  const ensured: string[] = [];
  const warnings: unknown[] = [];
  await recoverOrphanedRunsOnBoot({
    orgs: {
      list: () => [
        { orgId: 'org-a', name: 'A', description: '', role: 'relay' as const },
        { orgId: 'org-b', name: 'B', description: '', role: 'relay' as const },
      ],
    },
    threads: {
      listActiveRuns: async () => [
        { runId: 'run-1', threadId: 'thread-1', status: 'running' as const },
      ],
    },
    ensureRuntime: async (orgId) => {
      if (orgId === 'org-a') {
        throw new Error('boom');
      }
      ensured.push(orgId);
    },
    logger: {
      warn: (...args: unknown[]) => {
        warnings.push(args);
      },
    },
  });
  expect(ensured).toEqual(['org-b']);
  expect(warnings).toHaveLength(1);
});
