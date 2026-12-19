import type { Agent } from '@/entities/agent';
import { downloadAgentBundle } from '@/shared/api/agent-bundles';
import { toast } from '@/shared/ui/toast';

export async function exportAgentBundle(agent: Agent, orgId: string): Promise<boolean> {
  try {
    const name = await downloadAgentBundle(orgId, agent.id);
    toast.add({
      title: 'Agent bundle exported',
      description: `${name} · includes subagents and config`,
    });
    return true;
  } catch (error) {
    toast.add({
      title: error instanceof Error ? error.message : 'Export failed',
    });
    return false;
  }
}
