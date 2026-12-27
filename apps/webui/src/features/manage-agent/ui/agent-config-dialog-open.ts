import type { Agent } from '@/entities/agent';
import { dialog } from '@/shared/services/overlay';
import { AgentConfigDialog } from './agent-config-dialog';
import { DEFAULT_DIALOG_CLASS } from './agent-config-dialog-constants';

export function openAgentConfigDialog(agent: Agent | null, orgId: string) {
  return dialog.open(AgentConfigDialog, {
    title: agent ? `Configure ${agent.name}` : 'New agent',
    className: DEFAULT_DIALOG_CLASS,
    testId: 'agent-config-dialog',
    data: { agent, orgId },
  });
}
