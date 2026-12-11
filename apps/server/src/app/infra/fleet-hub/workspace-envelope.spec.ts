import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunEnvironment } from '@harnesys/contracts';
import { legacyWorkspaceFieldsOf } from '../../domain/fleet/pending-placement.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  type ResolvedSourceLocation,
  type ResolveSourceLocationInput,
  SourceLocationPort,
} from '../../domain/source/source-location.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { FakeLayout } from './work-executor.fixtures.ts';
import { prepareWorkerTarget } from './work-executor.util.ts';

const ORG = 'org-1';
const SOURCE_ID = 'src-1';
const THREAD_ID = 'thread-1';

const SOURCE: SourceRecord = {
  id: SOURCE_ID,
  orgId: ORG,
  name: 'source-1',
  description: null,
  distribution: { kind: 'host-bound', hostId: 'node-a' },
  uiVisibility: 'org',
  isDefault: false,
  vcs: null,
  availability: { hostIds: ['node-a'] },
  lspJson: null,
  fingerprintJson: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

class FakeMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: 'node-a', name: 'node-a', listen: '127.0.0.1:0', token: '' };
  }

  set(): void {}
}

class FakeSources extends SourceRegistryPort {
  async list(): Promise<SourceRecord[]> {
    return [SOURCE];
  }

  async findById(_orgId: string, sourceId: string): Promise<SourceRecord | null> {
    return sourceId === SOURCE_ID ? SOURCE : null;
  }

  async findBySourceId(): Promise<SourceRecord | null> {
    return null;
  }

  async findDefaultSource(): Promise<SourceRecord | null> {
    return null;
  }

  async setDefaultSource(): Promise<void> {}

  async insert(): Promise<void> {}

  async updateVisibility(): Promise<void> {}

  async updateName(): Promise<void> {}

  async updateDistribution(): Promise<void> {}

  async updateVcs(): Promise<void> {}

  async updateAvailability(): Promise<void> {}

  async updateLspJson(): Promise<void> {}

  async updateFingerprint(): Promise<void> {}

  async remove(): Promise<void> {}
}

class FakeSourceLocation extends SourceLocationPort {
  async resolve(input: ResolveSourceLocationInput): Promise<ResolvedSourceLocation> {
    const worktree = input.worktreeId !== undefined;
    return {
      sourceId: input.sourceId,
      hostId: input.hostId,
      absoluteRoot: worktree
        ? '/tmp/harnesys-test/sources/my-repo.feat-x'
        : '/tmp/harnesys-test/sources/my-repo',
      pathKind: worktree ? 'worktree' : 'source',
      worktreeId: input.worktreeId ?? null,
    };
  }
}

interface WorkerTargetOverride {
  environment?: RunEnvironment;
  directory?: string;
  sourceId?: string;
  worktreeId?: string;
}

async function primaryCwd(override: WorkerTargetOverride): Promise<string> {
  return (
    await prepareWorkerTarget({
      layout: new FakeLayout(),
      machineConfig: new FakeMachineConfig(),
      sources: new FakeSources(),
      sourceLocation: new FakeSourceLocation(),
      orgId: ORG,
      threadId: THREAD_ID,
      agent: { sharedSourceIds: [SOURCE_ID], config: {} },
      ...override,
    })
  ).paths.cwd;
}

const THREAD = '/tmp/harnesys-test/org-1/threads/thread-1';

describe('workspace envelope roundtrip', () => {
  test('worktree anchor keeps the same cwd on old nodes when no subpath is set', async () => {
    const environment: RunEnvironment = {
      anchor: { kind: 'source', sourceId: SOURCE_ID, worktreeId: 'wt-1' },
      cwd: 'anchor',
      provenance: 'run',
    };
    const modern = await primaryCwd({ environment });
    expect(modern).toBe('/tmp/harnesys-test/sources/my-repo.feat-x');
    expect(await primaryCwd({ ...legacyWorkspaceFieldsOf(environment) })).toBe(modern);
  });

  test('worktree subpath applies on the environment path and degrades on legacy fields', async () => {
    const environment: RunEnvironment = {
      anchor: { kind: 'source', sourceId: SOURCE_ID, worktreeId: 'wt-1' },
      subpath: 'packages/app',
      cwd: 'anchor',
      provenance: 'run',
    };
    expect(await primaryCwd({ environment })).toBe(
      '/tmp/harnesys-test/sources/my-repo.feat-x/packages/app',
    );
    expect(await primaryCwd({ ...legacyWorkspaceFieldsOf(environment) })).toBe(
      '/tmp/harnesys-test/sources/my-repo.feat-x',
    );
  });

  test('folder anchor materializes at the folder path for old and new nodes', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'hn-envelope-'));
    const environment: RunEnvironment = {
      anchor: { kind: 'folder', hostId: 'node-a', path: folder },
      cwd: 'anchor',
      provenance: 'thread',
    };
    expect(await primaryCwd({ environment })).toBe(folder);
    expect(await primaryCwd({ ...legacyWorkspaceFieldsOf(environment) })).toBe(folder);
  });

  test('source anchor keeps its subpath only on the environment path', async () => {
    const environment: RunEnvironment = {
      anchor: { kind: 'source', sourceId: SOURCE_ID },
      subpath: 'apps/web',
      cwd: 'anchor',
      provenance: 'agent',
    };
    expect(await primaryCwd({ environment })).toBe('/tmp/harnesys-test/sources/my-repo/apps/web');
    expect(await primaryCwd({ ...legacyWorkspaceFieldsOf(environment) })).toBe(THREAD);
  });

  test('thread environment materializes in the thread dir for either envelope shape', async () => {
    const environment: RunEnvironment = {
      anchor: null,
      cwd: 'thread',
      provenance: 'fallback',
    };
    expect(await primaryCwd({ environment })).toBe(THREAD);
    expect(await primaryCwd({ ...legacyWorkspaceFieldsOf(environment) })).toBe(THREAD);
  });

  test('missing folder path fails with an actionable message', async () => {
    const environment: RunEnvironment = {
      anchor: { kind: 'folder', path: '/tmp/hn-envelope-missing-folder' },
      cwd: 'anchor',
      provenance: 'thread',
    };
    await expect(primaryCwd({ environment })).rejects.toThrow(
      'run directory not found on host: /tmp/hn-envelope-missing-folder',
    );
  });
});
