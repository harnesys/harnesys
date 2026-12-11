import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { RunEnvironment } from '@harnesys/contracts';
import { HostFsLayoutPort } from '../machine/host-fs-layout.port.ts';
import { SourceLocationPort } from '../source/source-location.port.ts';
import { resolveRuntimePrimary } from './prepare-runtime-input.ts';

const ROOT = '/data';

function createLayout(): HostFsLayoutPort {
  const layout: Pick<HostFsLayoutPort, 'threadDir'> = {
    threadDir: (orgId, threadId) => join(ROOT, orgId, threadId),
  };
  return layout as HostFsLayoutPort;
}

function createSourceLocation(): SourceLocationPort {
  const port: Pick<SourceLocationPort, 'resolve'> = {
    resolve: async (input) => ({
      sourceId: input.sourceId,
      hostId: input.hostId,
      absoluteRoot: join(ROOT, 'sources', input.sourceId),
      pathKind: 'source',
      worktreeId: null,
    }),
  };
  return port as SourceLocationPort;
}

function deps() {
  return {
    orgId: 'org-1',
    threadId: 'thread-1',
    layout: createLayout(),
    localHostId: 'host-1',
    sourceLocation: createSourceLocation(),
  };
}

function environment(partial: Partial<RunEnvironment>): RunEnvironment {
  return { anchor: null, cwd: 'thread', provenance: 'fallback', ...partial };
}

const THREAD = join(ROOT, 'org-1', 'thread-1');

describe('resolveRuntimePrimary', () => {
  test('chat thread with a folder environment runs in that directory', async () => {
    const primary = await resolveRuntimePrimary(deps(), {
      environment: environment({
        anchor: { kind: 'folder', path: '/srv/project' },
        cwd: 'anchor',
        provenance: 'run',
      }),
    });
    expect(primary.primaryKind).toBe('directory');
    expect(primary.primaryDirectory).toBe('/srv/project');
  });

  test('empty environment falls back to the thread dir', async () => {
    expect(await resolveRuntimePrimary(deps())).toEqual({
      primaryDirectory: THREAD,
      primaryKind: 'thread',
    });
    expect(
      await resolveRuntimePrimary(deps(), {
        environment: environment({ anchor: null, cwd: 'thread', provenance: 'agent' }),
      }),
    ).toEqual({ primaryDirectory: THREAD, primaryKind: 'thread' });
  });

  test('issue worktree environment runs in the worktree root', async () => {
    const primary = await resolveRuntimePrimary(deps(), {
      environment: environment({
        anchor: { kind: 'source', sourceId: 'src-1', worktreeId: 'wt-1' },
        cwd: 'anchor',
        provenance: 'run',
      }),
    });
    const root = join(ROOT, 'sources', 'src-1');
    expect(primary.primaryKind).toBe('worktree');
    expect(primary.primaryDirectory).toBe(root);
    expect(primary.activeWorktree).toEqual({
      worktreeId: 'wt-1',
      sourceId: 'src-1',
      hostId: 'host-1',
      root,
    });
    expect(primary.primarySourceId).toBeUndefined();
  });

  test('issue source environment runs in the source root', async () => {
    const primary = await resolveRuntimePrimary(deps(), {
      environment: environment({
        anchor: { kind: 'source', sourceId: 'src-1' },
        cwd: 'anchor',
        provenance: 'run',
      }),
    });
    expect(primary.primaryKind).toBe('source');
    expect(primary.primaryDirectory).toBe(join(ROOT, 'sources', 'src-1'));
    expect(primary.primarySourceId).toBe('src-1');
    expect(primary.activeWorktree).toBeUndefined();
  });

  test('container source environment keeps the thread primary with an anchor present', async () => {
    const primary = await resolveRuntimePrimary(deps(), {
      environment: environment({
        anchor: { kind: 'source', sourceId: 'src-1' },
        cwd: 'thread',
        provenance: 'run',
      }),
    });
    expect(primary.primaryKind).toBe('thread');
    expect(primary.primaryDirectory).toBe(THREAD);
    expect(primary.primarySourceId).toBeUndefined();
  });

  test('schedule thread environment runs inside the thread dir', async () => {
    const primary = await resolveRuntimePrimary(deps(), {
      environment: environment({ anchor: null, cwd: 'thread', provenance: 'run' }),
    });
    expect(primary.primaryKind).toBe('thread');
    expect(primary.primaryDirectory).toBe(THREAD);
  });

  test('source subpath is joined onto the source root', async () => {
    const primary = await resolveRuntimePrimary(deps(), {
      environment: environment({
        anchor: { kind: 'source', sourceId: 'src-1' },
        cwd: 'anchor',
        subpath: 'apps/web',
        provenance: 'thread',
      }),
    });
    expect(primary.primaryKind).toBe('source');
    expect(primary.primaryDirectory).toBe(join(ROOT, 'sources', 'src-1', 'apps/web'));
  });
});
