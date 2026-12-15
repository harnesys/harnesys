import type { FieldValue, TriggerScripts, WorkspaceRef } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@/entities/agent';
import type { ClientAutomation } from '@/entities/automation';
import { deskAutomationsQueryKey } from '@/features/desk';
import type {
  AddonTriggerNotifyTargetBody,
  AddonTriggerScriptTargetBody,
  AddonTriggerThreadTargetBody,
} from '@/shared/api/addon-trigger-targets';
import { archiveOrgAddonTrigger, restoreOrgAddonTrigger } from '@/shared/api/addon-triggers';
import {
  createOrgAddonTrigger,
  deleteOrgAddonTrigger,
  orgAddonDetailQueryKey,
  patchOrgAddonTrigger,
} from '@/shared/api/addons';
import { archivedAutomationsQueryKey } from '@/shared/api/automations';

export interface AddonTriggerDialogData {
  orgId: string;
  addonId: string;
  kind: string;
  agents: Agent[];
  automation: ClientAutomation | null;
}

export type AddonTriggerDialogResult = { deleted: true } | { deleted: false };

export type AddonTriggerTargetKind = 'thread' | 'script' | 'notify';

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
  once: boolean;
  config: Record<string, FieldValue>;
}

export interface AddonTriggerBody {
  triggerId: string;
  label: string;
  config: Record<string, FieldValue>;
  instructions: string;
  target:
    | AddonTriggerThreadTargetBody
    | AddonTriggerScriptTargetBody
    | AddonTriggerNotifyTargetBody;
  enabled: boolean;
  once: boolean;
}

export function useAddonTriggerActions(
  orgId: string,
  addonId: string,
  automation: ClientAutomation | null,
): {
  save: (body: AddonTriggerBody) => Promise<void>;
  remove: () => Promise<boolean>;
  archive: () => Promise<void>;
  restore: () => Promise<void>;
  invalidate: () => Promise<void>;
} {
  const queryClient = useQueryClient();
  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orgAddonDetailQueryKey(orgId, addonId) }),
      queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
      queryClient.invalidateQueries({ queryKey: archivedAutomationsQueryKey(orgId) }),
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
  const archive = async (): Promise<void> => {
    if (!automation) {
      return;
    }
    await archiveOrgAddonTrigger(orgId, addonId, automation.id);
    await invalidate();
  };
  const restore = async (): Promise<void> => {
    if (!automation) {
      return;
    }
    await restoreOrgAddonTrigger(orgId, addonId, automation.id);
    await invalidate();
  };
  return { save, remove, archive, restore, invalidate };
}
