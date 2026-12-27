import { useNavigate } from 'react-router';
import type { Agent } from '@/entities/agent';
import { saveAgentAsPreset } from '@/features/preset-marketplace/model/save-agent-as-preset';
import { studioPath } from '@/shared/config/routes';
import { AgentConfigFooter } from './agent-config-footer';

interface AgentConfigDialogFooterProps {
  activeAgent: Agent | null;
  labAgent: Agent | null;
  orgId: string;
  nameValue: string;
  canDelete: boolean;
  canSaveAsPreset: boolean;
  saveBlockReason?: string | null;
  onCancel: () => void;
  onDelete: () => void;
  onCloseForLab: () => void;
}

export function AgentConfigDialogFooter({
  activeAgent,
  labAgent,
  orgId,
  nameValue,
  canDelete,
  canSaveAsPreset,
  saveBlockReason,
  onCancel,
  onDelete,
  onCloseForLab,
}: AgentConfigDialogFooterProps) {
  const navigate = useNavigate();
  const nameMissing = nameValue.trim().length === 0;
  const blockedReason = nameMissing ? 'Name is required' : (saveBlockReason ?? undefined);
  return (
    <AgentConfigFooter
      canDelete={canDelete}
      canSaveAsPreset={canSaveAsPreset}
      canSave={!nameMissing && saveBlockReason == null}
      saveTitle={blockedReason}
      onCancel={onCancel}
      onOpenLab={
        labAgent
          ? () => {
              onCloseForLab();
              void navigate(studioPath.evalNew(orgId, labAgent.id));
            }
          : undefined
      }
      onSaveAsPreset={
        canSaveAsPreset && activeAgent
          ? () => {
              void saveAgentAsPreset(activeAgent, orgId);
            }
          : undefined
      }
      onDelete={onDelete}
    />
  );
}
