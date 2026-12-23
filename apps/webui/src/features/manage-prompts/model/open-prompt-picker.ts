import type { Prompt } from '@harnesys/contracts';
import { openPromptEditor } from '../ui/prompt-editor-dialog';
import { openPromptPickerDialog } from '../ui/prompt-picker-dialog';

export interface OpenPromptPickerData {
  orgId: string;
  agentId?: string;
}

export async function openPromptPicker({
  orgId,
  agentId,
}: OpenPromptPickerData): Promise<Prompt | null> {
  if (!orgId) {
    return null;
  }
  const picked = await openPromptPickerDialog({
    orgId,
    ...(agentId ? { agentId } : {}),
  });
  if (!picked) {
    return null;
  }
  if (picked.kind === 'insert') {
    return picked.prompt;
  }
  if (picked.kind === 'create') {
    return openPromptEditor({
      orgId,
      ...(agentId ? { initialAgentId: agentId } : {}),
      ...(picked.name ? { initialName: picked.name } : {}),
    });
  }
  return openPromptEditor({ orgId, prompt: picked.prompt });
}
