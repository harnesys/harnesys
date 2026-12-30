import { describe, expect, test } from 'bun:test';
import type { SourceVcs } from '@harnesys/contracts';
import {
  FakeMachineConfig,
  FakeMaterializations,
  FakeSources,
  FakeWorktrees,
  HOST_LOCAL,
  ORG,
  SRC,
} from './runtime-prompt.fakes.ts';
import { runRuntimePromptInfo, withOsSandboxPrompt } from './runtime-prompt.ts';

const REMOTE_VCS: SourceVcs = {
  engine: 'git',
  remoteUrl: 'https://github.com/org/repo',
  credRef: null,
  defaultBranch: 'main',
};
function prepared(
  preparedHost: string,
  activeWorktree?: { worktreeId: string; sourceId: string; root: string },
) {
  return {
    agent: { id: 'agent-1', sharedSourceIds: [SRC] },
    runtime: {
      hostId: preparedHost,
      primaryDirectory: '/org/thread',
      primaryKind: 'thread' as const,
      threadDir: '/org/thread',
      ...(activeWorktree ? { activeWorktree } : {}),
    },
  };
}
function sourcePrepared(kind: 'git' | 'folder') {
  return {
    agent: { id: 'agent-1', sharedSourceIds: [SRC] },
    runtime: {
      hostId: HOST_LOCAL,
      primaryDirectory: '/shared/harnesys',
      primaryKind: 'source' as const,
      threadDir: '/org/thread',
      primarySource: { sourceId: SRC, name: 'harnesys', kind },
    },
  };
}

describe('runRuntimePromptInfo', () => {
  test('includes shared source only when materialized on the current host', async () => {
    const onHost = await runRuntimePromptInfo(
      {
        orgId: ORG,
        machineConfig: new FakeMachineConfig(),
        sources: new FakeSources(null),
        materializations: new FakeMaterializations('/shared/harnesys'),
      },
      prepared(HOST_LOCAL),
      undefined,
    );
    expect(onHost.sharedSources).toEqual([
      {
        name: 'harnesys',
        path: '/shared/harnesys',
        description: 'monorepo',
        indexState: 'not-indexed',
      },
    ]);

    const notOnHost = await runRuntimePromptInfo(
      {
        orgId: ORG,
        machineConfig: new FakeMachineConfig(),
        sources: new FakeSources(null),
        materializations: new FakeMaterializations(null),
      },
      prepared(HOST_LOCAL),
      undefined,
    );
    expect(notOnHost.sharedSources).toEqual([]);
  });

  test('container isolation yields container environment, host isolation yields host', async () => {
    const deps = {
      orgId: ORG,
      machineConfig: new FakeMachineConfig(),
      sources: new FakeSources(null),
      materializations: new FakeMaterializations(null),
    };
    const container = await runRuntimePromptInfo(deps, prepared(HOST_LOCAL), {
      anchor: { kind: 'source', sourceId: SRC },
      cwd: 'thread',
      provenance: 'run',
      isolation: { mode: 'container', image: 'workspace:latest' },
    });
    expect(container.environment).toBe('container');
    const host = await runRuntimePromptInfo(deps, prepared(HOST_LOCAL), undefined);
    expect(host.environment).toBe('host');
  });

  test('active worktree renders worktree block with repository and branch', async () => {
    const info = await runRuntimePromptInfo(
      {
        orgId: ORG,
        machineConfig: new FakeMachineConfig(),
        sources: new FakeSources(REMOTE_VCS),
        materializations: new FakeMaterializations(null),
        worktrees: new FakeWorktrees('feat/x'),
      },
      prepared(HOST_LOCAL, {
        worktreeId: 'wt-1',
        sourceId: SRC,
        root: '/worktrees/repo-feat-x',
      }),
      undefined,
    );
    expect(info.worktree).toEqual({
      repository: 'https://github.com/org/repo',
      branch: 'feat/x',
      path: '/worktrees/repo-feat-x',
    });
  });

  test('source primary fills the prompt source with kind and bound branch for git', async () => {
    const base = {
      orgId: ORG,
      machineConfig: new FakeMachineConfig(),
      materializations: new FakeMaterializations(null),
    };
    const gitDeps = { ...base, sources: new FakeSources(REMOTE_VCS) };
    const git = await runRuntimePromptInfo(gitDeps, sourcePrepared('git'), {
      anchor: { kind: 'source', sourceId: SRC },
      cwd: 'anchor',
      branch: 'feat/x',
      provenance: 'run',
    });
    expect(git.primarySource).toEqual({ name: 'harnesys', kind: 'git', branch: 'feat/x' });
    const unbound = await runRuntimePromptInfo(gitDeps, sourcePrepared('git'), undefined);
    expect(unbound.primarySource).toEqual({ name: 'harnesys', kind: 'git' });
    const folder = await runRuntimePromptInfo(
      { ...base, sources: new FakeSources(null) },
      sourcePrepared('folder'),
      undefined,
    );
    expect(folder.primarySource).toEqual({ name: 'harnesys', kind: 'folder' });
    expect(folder.worktree).toBeUndefined();
  });

  test('host OS sandbox on the environment becomes prompt osSandbox', async () => {
    const deps = {
      orgId: ORG,
      machineConfig: new FakeMachineConfig(),
      sources: new FakeSources(null),
      materializations: new FakeMaterializations(null),
    };
    const info = await runRuntimePromptInfo(deps, prepared(HOST_LOCAL), {
      anchor: { kind: 'source', sourceId: SRC },
      cwd: 'thread',
      provenance: 'run',
      isolation: { mode: 'host', sandboxPolicy: { mode: 'os', network: 'deny' } },
    });
    expect(info.osSandbox).toEqual({ network: 'deny' });
    const unrestricted = await runRuntimePromptInfo(deps, prepared(HOST_LOCAL), {
      anchor: { kind: 'source', sourceId: SRC },
      cwd: 'thread',
      provenance: 'run',
      isolation: { mode: 'host', sandboxPolicy: { mode: 'off' } },
    });
    expect(unrestricted.osSandbox).toBeUndefined();
  });

  test('withOsSandboxPrompt overlays agent override onto the environment prompt', async () => {
    const deps = {
      orgId: ORG,
      machineConfig: new FakeMachineConfig(),
      sources: new FakeSources(null),
      materializations: new FakeMaterializations(null),
    };
    const fromProfile = await runRuntimePromptInfo(deps, prepared(HOST_LOCAL), {
      anchor: { kind: 'source', sourceId: SRC },
      cwd: 'thread',
      provenance: 'run',
      isolation: { mode: 'host', sandboxPolicy: { mode: 'os', network: 'deny' } },
    });
    expect(withOsSandboxPrompt(fromProfile, { mode: 'off' }).osSandbox).toBeUndefined();
    expect(withOsSandboxPrompt(fromProfile, { mode: 'os', network: 'allow' }).osSandbox).toEqual({
      network: 'allow',
    });
  });
});
