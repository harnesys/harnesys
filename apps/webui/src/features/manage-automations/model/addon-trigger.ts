import type { FieldValue, TriggerScripts, WorkspaceRef } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@/entities/agent';
import type { ClientAutomation } from '@/entities/automation';
import { deskAutomationsQueryKey } from '@/features/desk';
import type {
  AddonTriggerNotifyTargetBody,
  AddonTriggerThreadTargetBody,
} from '@/shared/api/addon-trigger-targets';
import {
  createOrgAddonTrigger,
  deleteOrgAddonTrigger,
  orgAddonDetailQueryKey,
  patchOrgAddonTrigger,
} from '@/shared/api/addons';

export interface AddonTriggerDialogData {
  orgId: string;
  addonId: string;
  kind: string;
  agents: Agent[];
  automation: ClientAutomation | null;
}

export type AddonTriggerDialogResult = { deleted: true } | { deleted: false };

export type AddonTriggerTargetKind = 'thread' | 'notify';

export interface AddonTriggerDraft {
  label: string;
  agentId: string;
  targetKind: AddonTriggerTargetKind;
  threadId: string;
  modeId: string;
  workspace: WorkspaceRef | null;
  scripts: TriggerScripts;
  instructions: string;
  channel: string;
  recipient: Record<string, FieldValue>;
  enabled: boolean;
  config: Record<string, FieldValue>;
}

export interface AddonTriggerBody {
  triggerId: string;
  label: string;
  config: Record<string, FieldValue>;
  instructions: string;
  target: AddonTriggerThreadTargetBody | AddonTriggerNotifyTargetBody;
  enabled: boolean;
}

export function useAddonTriggerActions(
  orgId: string,
  addonId: string,
  automation: ClientAutomation | null,
): {
  save: (body: AddonTriggerBody) => Promise<void>;
  remove: () => Promise<boolean>;
  invalidate: () => Promise<void>;
} {
  const queryClient = useQueryClient();
  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orgAddonDetailQueryKey(orgId, addonId) }),
      queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
    ]);
  };
  const save = async (body: AddonTriggerBody) => {
    if (automation) {
      await patchOrgAddonTrigger(orgId, addonId, automation.id, body);
    } else {
      await createOrgAddonTrigger(orgId, addonId, body);
    }
    await invalidate();
  };
  const remove = async (): Promise<boolean> => {
    if (!automation) {
      return false;
    }
    await deleteOrgAddonTrigger(orgId, addonId, automation.id);
    await invalidate();
    return true;
  };
  return { save, remove, invalidate };
}
