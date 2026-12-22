import type { Agent } from '@/entities/agent';
import { exportAgentPresetBody } from '@/shared/api';
import { toast } from '@/shared/ui/toast';
import { openSavePresetDialog } from '../ui/save-preset-dialog';

export async function saveAgentAsPreset(agent: Agent, orgId: string): Promise<boolean> {
  try {
    const body = await exportAgentPresetBody(orgId, agent.id);
    const saved = await openSavePresetDialog({
      orgId,
      kind: 'agent',
      body,
      name: body.agent.name,
    });
    return saved !== null;
  } catch (error) {
    toast.add({
      title: error instanceof Error ? error.message : 'Could not prepare the preset',
    });
    return false;
  }
}
