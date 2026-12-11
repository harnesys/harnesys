import { describe, expect, it } from 'bun:test';
import type { SourceDistribution } from '@harnesys/contracts';
import { sourceCapabilities } from './source-capabilities.ts';

const LOCAL_HOST_ID = '11111111-1111-4111-8111-111111111111';
const REMOTE_HOST_ID = '22222222-2222-4222-8222-222222222222';

const ALL = {
  files: true,
  watch: true,
  git: true,
  lsp: true,
  knowledge: true,
  agentRuns: true,
  terminal: true,
};

const GIT_VCS = {
  engine: 'git' as const,
  remoteUrl: null,
  credRef: null,
  defaultBranch: 'main',
};

describe('sourceCapabilities', () => {
  it('grants every capability to a git source bound to the local host', () => {
    expect(
      sourceCapabilities(
        { kind: 'host-bound', hostId: LOCAL_HOST_ID },
        { localHostId: LOCAL_HOST_ID, vcs: GIT_VCS, primaryWorktreeState: 'ready' },
      ),
    ).toEqual(ALL);
  });

  it('withholds git from a local folder without vcs', () => {
    expect(
      sourceCapabilities(
        { kind: 'host-bound', hostId: LOCAL_HOST_ID },
        { localHostId: LOCAL_HOST_ID, vcs: null, primaryWorktreeState: 'ready' },
      ),
    ).toEqual({ ...ALL, git: false });
  });

  it('withholds git from a local source without a ready primary worktree', () => {
    expect(
      sourceCapabilities(
        { kind: 'host-bound', hostId: LOCAL_HOST_ID },
        { localHostId: LOCAL_HOST_ID, vcs: GIT_VCS, primaryWorktreeState: null },
      ),
    ).toEqual({ ...ALL, git: false });
  });

  it('limits a source bound to a remote fleet node to files and agent runs', () => {
    expect(
      sourceCapabilities(
        { kind: 'host-bound', hostId: REMOTE_HOST_ID },
        { localHostId: LOCAL_HOST_ID, vcs: GIT_VCS },
      ),
    ).toEqual({
      files: true,
      watch: false,
      git: false,
      lsp: false,
      knowledge: false,
      agentRuns: true,
      terminal: false,
    });
  });

  it('grants every capability to an addon-cloud source', () => {
    expect(
      sourceCapabilities(
        {
          kind: 'addon-cloud',
          addonId: 'github',
          sourceKindId: 'repo',
          remoteFolderId: 'folder-1',
        },
        { localHostId: LOCAL_HOST_ID, vcs: GIT_VCS },
      ),
    ).toEqual(ALL);
  });

  it('limits an ssh source to files and terminal', () => {
    expect(
      sourceCapabilities(
        {
          kind: 'ssh',
          connectionId: '33333333-3333-4333-8333-333333333333',
          remotePath: '/srv/app',
        },
        { localHostId: LOCAL_HOST_ID, vcs: GIT_VCS },
      ),
    ).toEqual({
      files: true,
      watch: false,
      git: false,
      lsp: false,
      knowledge: false,
      agentRuns: false,
      terminal: true,
    });
  });

  it('falls back to the safe minimum for an unknown distribution', () => {
    const unknown = JSON.parse('{"kind":"unknown-kind"}') as SourceDistribution;
    expect(sourceCapabilities(unknown, { localHostId: LOCAL_HOST_ID, vcs: null })).toEqual({
      files: false,
      watch: false,
      git: false,
      lsp: false,
      knowledge: false,
      agentRuns: false,
      terminal: false,
    });
  });
});
