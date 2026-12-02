import { ForbiddenException } from '@harnesys/brix';
import type { RunAttribution, RunVia } from 'harnesys';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { type ActiveRunSource, attributionOf, type RunAttributionNames } from './thread.helpers.ts';

export interface RunStartAttribution {
  startedByUserId?: string;
  via: RunVia;
}

export function userRunStart(principal: Principal): RunStartAttribution {
  if (principal.kind !== 'user') {
    return { via: 'agent' };
  }
  return { startedByUserId: principal.userId, via: 'direct' };
}

export function principalUserId(principal: Principal | undefined): string | null {
  return principal && principal.kind === 'user' ? principal.userId : null;
}

export function mechanicalRunStart(ownerUserId: string | null): RunStartAttribution {
  return ownerUserId ? { startedByUserId: ownerUserId, via: 'agent' } : { via: 'agent' };
}

export function recordOwnerOnWrite(
  current: string | null,
  actorUserId: string | null,
): string | null {
  return current ?? actorUserId;
}

export function assertRunStart(attribution: RunStartAttribution | undefined): void {
  if (!attribution) {
    throw new ForbiddenException('run start carries no attribution');
  }
  if (attribution.via === 'direct' && !attribution.startedByUserId) {
    throw new ForbiddenException('direct run start requires a user principal');
  }
}

export function attributedRun(
  attribution: RunStartAttribution,
  onNodeId: string | null,
): RunAttribution {
  return {
    startedByUserId: attribution.startedByUserId,
    via: attribution.via,
    onNodeId,
  };
}

export async function runAttributionNamesOf(
  users: UserRepository,
  nodes: NodeRepository,
  orgId: string,
  activeRuns: readonly ActiveRunSource[],
): Promise<RunAttributionNames> {
  const userIds = new Set<string>();
  const nodeIds = new Set<string>();
  for (const active of activeRuns) {
    const attribution = attributionOf(active);
    if (attribution.startedByUserId) {
      userIds.add(attribution.startedByUserId);
    }
    if (attribution.onNodeId) {
      nodeIds.add(attribution.onNodeId);
    }
  }
  const userNames = new Map<string, string | undefined>();
  const nodeNames = new Map<string, string | undefined>();
  await Promise.all(
    [...userIds].map(async (userId) => {
      userNames.set(userId, (await users.findById(userId))?.name);
    }),
  );
  await Promise.all(
    [...nodeIds].map(async (nodeId) => {
      nodeNames.set(nodeId, (await nodes.findById(orgId, nodeId))?.name);
    }),
  );
  return {
    userNameOf: (userId) => userNames.get(userId),
    nodeNameOf: (nodeId) => nodeNames.get(nodeId),
  };
}

export async function auditRunStart(
  audit: OrgAudit,
  input: {
    orgId: string;
    runId: string;
    attribution: RunAttribution;
    triggerId: string;
  },
): Promise<void> {
  await audit.append(
    input.orgId,
    orgAuditRow(new Date().toISOString(), {
      actorKind: input.attribution.startedByUserId ? 'user' : 'machine',
      actorId: input.attribution.startedByUserId ?? input.triggerId,
      viaNodeId: input.attribution.onNodeId ?? null,
      action: 'run_started',
      resource: input.runId,
      result: 'accepted',
    }),
  );
}
