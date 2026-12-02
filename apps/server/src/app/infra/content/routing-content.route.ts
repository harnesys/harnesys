import type { OrgExecutionSnapshot, SourceDistribution } from '@harnesys/contracts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { boundHostId } from '../../domain/source/ui-visibility.policy.ts';
import { createSnapshotSourceRegistry } from '../fleet-hub/snapshot-registry.ts';

export type ContentRouteTarget =
  | { kind: 'local' }
  | { kind: 'fleet'; hostId: string }
  | { kind: 'ssh'; connectionId: string; remotePath: string };

export async function findSourceForContentRoute(input: {
  orgId: string;
  sourceId: string;
  local: SourceRecord | null;
  snapshot: OrgExecutionSnapshot | null;
}): Promise<SourceRecord | null> {
  if (input.local) {
    return input.local;
  }
  if (!input.snapshot) {
    return null;
  }
  return await createSnapshotSourceRegistry(input.snapshot).findById(input.orgId, input.sourceId);
}

export function contentRouteTarget(input: {
  localHostId: string;
  distribution: SourceDistribution;
  readyHostIds?: readonly string[];
}): ContentRouteTarget {
  if (input.distribution.kind === 'ssh') {
    return {
      kind: 'ssh',
      connectionId: input.distribution.connectionId,
      remotePath: input.distribution.remotePath,
    };
  }
  const bound = boundHostId(input.distribution);
  if (bound) {
    return bound === input.localHostId ? { kind: 'local' } : { kind: 'fleet', hostId: bound };
  }
  const ready = input.readyHostIds ?? [];
  if (ready.includes(input.localHostId)) {
    return { kind: 'local' };
  }
  const remoteReady = ready.find((hostId) => hostId !== input.localHostId);
  if (remoteReady) {
    return { kind: 'fleet', hostId: remoteReady };
  }
  return { kind: 'local' };
}

export function readyContentHostIds(input: {
  localReady: boolean;
  localHostId: string;
  projectionReadyHostIds: readonly string[];
  materializationReadyHostIds: readonly string[];
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (hostId: string) => {
    if (seen.has(hostId)) {
      return;
    }
    seen.add(hostId);
    out.push(hostId);
  };
  if (input.localReady) {
    push(input.localHostId);
  }
  for (const hostId of input.projectionReadyHostIds) {
    push(hostId);
  }
  for (const hostId of input.materializationReadyHostIds) {
    push(hostId);
  }
  return out;
}
