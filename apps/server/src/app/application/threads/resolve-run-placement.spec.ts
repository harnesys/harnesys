import { describe, expect, test } from 'bun:test';
import type {
  MaterializationState,
  RunEnvironment,
  RunEnvironmentAnchor,
} from '@harnesys/contracts';
import { FleetHubPort, type FleetPresenceNode } from '../../domain/fleet/fleet-hub.port.ts';
import type { MaterializationRecord } from '../../domain/source/source-materialization.port.ts';
import {
  FakeClaims,
  FakeMaterializations,
  FakeProfiles,
  FakeWorktrees,
  PROFILE,
  WORKTREE,
} from './resolve-run-placement.fixtures.ts';
import { resolveRunPlacement } from './resolve-run-placement.ts';

const ORG = 'org-1';
const SOURCE = 'src-1';

function presenceNode(id: string): FleetPresenceNode {
  return {
    id,
    name: id,
    role: 'worker',
    status: 'online',
    lastSeenAt: '2026-10-22T00:00:00.000Z',
    enrolledAt: '2026-10-01T00:00:00.000Z',
    diskFreeBytes: 1_000_000,
    diskTotalBytes: 2_000_000,
    dockerAvailable: null,
    osSandboxAvailable: null,
  };
}

function materialization(hostId: string, state: MaterializationState): MaterializationRecord {
  return {
    orgId: ORG,
    sourceId: SOURCE,
    hostId,
    origin: 'managed',
    localPath: `/sources/${SOURCE}`,
    pathKey: `/sources/${SOURCE}`,
    layoutVersion: 2,
    operationId: 'op-1',
    state,
    lastError: null,
    revision: 1,
    updatedAt: '2026-10-01T00:00:00.000Z',
    lastConflictPaths: [],
    refreshRequired: false,
  };
}

function fakeHub(nodes: FleetPresenceNode[]): FleetHubPort {
  const port: Pick<FleetHubPort, 'listPresence'> = { listPresence: async () => nodes };
  return port as FleetHubPort;
}

interface PlacementOverrides {
  environment?: RunEnvironment | null;
  materializations?: MaterializationRecord[];
}

function environmentOf(anchor: RunEnvironmentAnchor | null): RunEnvironment {
  return { anchor, cwd: anchor === null ? 'thread' : 'anchor', provenance: 'run' };
}

function placement(overrides?: PlacementOverrides) {
  return resolveRunPlacement({
    orgId: ORG,
    runId: 'run-1',
    agentProfileId: PROFILE.id,
    ...(overrides?.environment !== undefined ? { environment: overrides.environment } : {}),
    profiles: new FakeProfiles(),
    hub: fakeHub([presenceNode('node-a'), presenceNode('node-b')]),
    claims: new FakeClaims(),
    worktrees: new FakeWorktrees(),
    ...(overrides?.materializations !== undefined
      ? { materializations: new FakeMaterializations(overrides.materializations) }
      : {}),
  });
}

describe('resolveRunPlacement', () => {
  test('worktree anchor pins placement to the worktree host', async () => {
    const decision = await placement({
      environment: environmentOf({ kind: 'source', sourceId: SOURCE, worktreeId: WORKTREE.id }),
    });
    expect(decision.kind).toBe('selected');
    if (decision.kind === 'selected') {
      expect(decision.nodeId).toBe('node-b');
    }
  });

  test('folder anchor pins placement to the anchor host', async () => {
    const decision = await placement({
      environment: environmentOf({ kind: 'folder', hostId: 'node-b', path: '/var/lib/shared' }),
    });
    expect(decision.kind).toBe('selected');
    if (decision.kind === 'selected') {
      expect(decision.nodeId).toBe('node-b');
    }
  });

  test('pin outside the profile is unavailable', async () => {
    const decision = await placement({
      environment: environmentOf({ kind: 'folder', hostId: 'node-c', path: '/tmp/x' }),
    });
    expect(decision.kind).toBe('unavailable');
  });

  test('source anchor requires the anchor source', async () => {
    const decision = await placement({
      environment: environmentOf({ kind: 'source', sourceId: SOURCE }),
    });
    expect(decision.request.requiredSources).toEqual([{ sourceId: SOURCE, access: 'write' }]);
    expect(decision.kind).toBe('selected');
    if (decision.kind === 'selected') {
      expect(decision.nodeId).toBe('node-a');
    }
  });

  test('sourcesReady follows source materializations per node', async () => {
    const anchor = { kind: 'source' as const, sourceId: SOURCE };
    const decision = await placement({
      environment: environmentOf(anchor),
      materializations: [materialization('node-a', 'absent'), materialization('node-b', 'ready')],
    });
    expect(decision.kind).toBe('selected');
    if (decision.kind === 'selected') {
      expect(decision.nodeId).toBe('node-b');
    }
    const nodeA = decision.candidates.find((candidate) => candidate.nodeId === 'node-a');
    expect(nodeA?.reasons).toContain('source-not-ready');
    const nowhere = await placement({
      environment: environmentOf(anchor),
      materializations: [materialization('node-a', 'materializing')],
    });
    expect(nowhere.kind).toBe('unavailable');
  });

  test('thread placement does not gate on sources', async () => {
    const decision = await placement({ environment: environmentOf(null) });
    expect(decision.request.requiredSources).toEqual([]);
    expect(decision.kind).toBe('selected');
    if (decision.kind === 'selected') {
      expect(decision.nodeId).toBe('node-a');
    }
  });
});
