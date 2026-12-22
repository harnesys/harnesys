import type { AgentPresetBody } from '@harnesys/contracts';
import { toast } from '@/shared/ui/toast';
import { openAgentConfigDialog } from './agent-dialogs';
import {
  agentDraftFromPreset,
  type CreateAgentFromPresetResult,
  createAgentFromPreset,
} from './create-agent-from-preset';
import { updateAgent, updateAgentCapabilities } from './update-agent';

export async function createAgentFromPresetFlow(
  orgId: string,
  presetId: string,
  body: AgentPresetBody,
): Promise<CreateAgentFromPresetResult | null> {
  const draft = agentDraftFromPreset(body);
  const result = await openAgentConfigDialog(draft, orgId);
  if (!result) {
    return null;
  }
  try {
    return await createFromPreset(orgId, presetId, result);
  } catch (error) {
    toast.add({
      title: error instanceof Error ? error.message : 'Could not create agent',
    });
    return null;
  }
}

async function createFromPreset(
  orgId: string,
  presetId: string,
  result: NonNullable<Awaited<ReturnType<typeof openAgentConfigDialog>>>,
) {
  const created = await createAgentFromPreset(orgId, presetId, {
    name: result.fields.name,
  });
  if (!created) {
    return null;
  }
  const instructions = result.fields.instructions.trim() || created.agent.instructions;
  await updateAgent(orgId, created.agent.id, {
    ...result.fields,
    instructions,
  });
  await updateAgentCapabilities(orgId, created.agent.id, result.capabilities);
  return created;
}
