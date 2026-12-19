import { useNavigate } from 'react-router';
import type { Agent } from '@/entities/agent';
import { saveAgentAsPreset } from '@/features/preset-marketplace/model/save-agent-as-preset';
import { studioPath } from '@/shared/config/routes';
import { exportAgentBundle } from '../model/export-agent-bundle';
import { AgentConfigFooter } from './agent-config-footer';

interface AgentConfigDialogFooterProps {
  activeAgent: Agent | null;
  labAgent: Agent | null;
  orgId: string;
  nameValue: string;
  canDelete: boolean;
  canSaveAsPreset: boolean;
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
  onCancel,
  onDelete,
  onCloseForLab,
}: AgentConfigDialogFooterProps) {
  const navigate = useNavigate();
  return (
    <AgentConfigFooter
      canDelete={canDelete}
      canSaveAsPreset={canSaveAsPreset}
      canExportBundle={canSaveAsPreset}
      canSave={nameValue.trim().length > 0}
      saveTitle={nameValue.trim().length === 0 ? 'Name is required' : undefined}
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
      onExportBundle={
        canSaveAsPreset && activeAgent
          ? () => {
              void exportAgentBundle(activeAgent, orgId);
            }
          : undefined
      }
      onDelete={onDelete}
    />
  );
}
