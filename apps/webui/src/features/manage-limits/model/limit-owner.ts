import type { CapacityEntry } from '@harnesys/contracts';
import { type Agent, useAgentStore } from '@/entities/agent';
import {
  openAgentConfigDialog,
  refreshOrgAgents,
  updateAgent,
  updateAgentCapabilities,
} from '@/features/manage-agent';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';

export type LimitOwnerTarget =
  | { kind: 'navigate'; to: string; label: string }
  | { kind: 'agent'; agentId: string; label: string };

export function limitOwnerTarget(orgId: string, entry: CapacityEntry): LimitOwnerTarget {
  switch (entry.scopeKind) {
    case 'organization':
      return {
        kind: 'navigate',
        to: studioPath.settings(orgId, 'general'),
        label: 'Organization settings',
      };
    case 'board':
      return {
        kind: 'navigate',
        to: studioPath.board(orgId, entry.owner.id),
        label: 'Board settings',
      };
    case 'column':
      return {
        kind: 'navigate',
        to: studioPath.board(orgId, boardIdOfColumn(entry.owner.id)),
        label: 'Board settings',
      };
    case 'agent':
      return { kind: 'agent', agentId: entry.owner.id, label: 'Agent config' };
    case 'provider':
    case 'model':
      return {
        kind: 'navigate',
        to: studioPath.settings(orgId, 'providers'),
        label: 'Providers',
      };
  }
}

function boardIdOfColumn(scopeId: string): string {
  return scopeId.split(':')[0] ?? scopeId;
}

export async function openAgentLimitEditor(orgId: string, agentId: string): Promise<void> {
  const agent = await resolveAgent(orgId, agentId);
  if (!agent) {
    toast.add({ title: 'Agent unavailable' });
    return;
  }
  const result = await openAgentConfigDialog(agent, orgId);
  if (!result || result.deleted) {
    return;
  }
  try {
    await updateAgent(orgId, agent.id, result.fields);
    await updateAgentCapabilities(orgId, agent.id, result.capabilities);
    toast.add({ title: 'Agent updated', description: agent.name });
  } catch (error) {
    toast.add({
      title: error instanceof Error ? error.message : 'Could not save agent',
    });
  }
}

async function resolveAgent(orgId: string, agentId: string): Promise<Agent | null> {
  const known = useAgentStore.getState().byId(agentId);
  if (known) {
    return known;
  }
  try {
    const refreshed = await refreshOrgAgents(orgId);
    return refreshed.find((item) => item.id === agentId) ?? null;
  } catch {
    return null;
  }
}
