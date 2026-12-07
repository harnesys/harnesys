import type { ActorPublic } from '@harnesys/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { useAgentStore } from '@/entities/agent';
import {
  openAgentConfigDialog,
  refreshOrgAgents,
  updateAgent,
  updateAgentCapabilities,
} from '@/features/manage-agent';
import { orgActorsQueryKey } from '@/shared/api/actors';
import { orgDepartmentsQueryKey } from '@/shared/api/departments';
import { orgAgentCapabilitiesQueryKey } from '@/shared/api/org-capabilities';
import { toast } from '@/shared/ui/toast';

export async function openAgentSettings(
  orgId: string,
  actor: ActorPublic,
  queryClient: QueryClient,
): Promise<void> {
  const agentId = actor.agentId;
  let agent =
    agentId === null
      ? null
      : (useAgentStore.getState().items.find((item) => item.id === agentId) ?? null);
  if (agentId !== null && !agent) {
    const refreshed = await refreshOrgAgents(orgId);
    agent = refreshed.find((item) => item.id === agentId) ?? null;
  }
  if (!agent) {
    toast.add({ title: 'Agent unavailable', description: actor.displayName });
    return;
  }
  const result = await openAgentConfigDialog(agent, orgId);
  if (!result) {
    return;
  }
  if (result.deleted) {
    await queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) });
    await queryClient.invalidateQueries({ queryKey: orgDepartmentsQueryKey(orgId) });
    return;
  }
  try {
    await updateAgent(orgId, agent.id, result.fields);
    await updateAgentCapabilities(orgId, agent.id, result.capabilities);
    await queryClient.invalidateQueries({
      queryKey: orgAgentCapabilitiesQueryKey(orgId, agent.id),
    });
    await queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) });
    await queryClient.invalidateQueries({ queryKey: orgDepartmentsQueryKey(orgId) });
    toast.add({ title: 'Agent updated', description: agent.name });
  } catch (caught) {
    toast.add({
      title: caught instanceof Error ? caught.message : 'Could not save agent',
    });
  }
}
