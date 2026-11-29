import { useQueryClient } from '@tanstack/react-query';
import { deskAutomationsQueryKey } from '@/features/desk';
import {
  deleteOrgAddonTrigger,
  orgAddonDetailQueryKey,
  setOrgAddonTriggerEnabled,
} from '@/shared/api/addons';
import {
  createSubscriptionTrigger,
  PLATFORM_TRIGGER_ADDON_ID,
  patchSubscriptionTrigger,
  type SubscriptionUpsertBody,
} from '@/shared/api/subscriptions';

export interface SubscriptionActions {
  create: (body: SubscriptionUpsertBody) => Promise<void>;
  patch: (instanceId: string, body: SubscriptionUpsertBody) => Promise<void>;
  remove: (instanceId: string) => Promise<void>;
  setEnabled: (instanceId: string, enabled: boolean) => Promise<void>;
}

/**
 * Subscriptions are trigger instances under the `platform` sentinel owner:
 * writes go to the platform trigger endpoints, invalidation covers the
 * trigger list key and the desk automations read model.
 */
export function useSubscriptionActions(orgId: string): SubscriptionActions {
  const queryClient = useQueryClient();
  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: orgAddonDetailQueryKey(orgId, PLATFORM_TRIGGER_ADDON_ID),
      }),
      queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
    ]);
  };
  const create = async (body: SubscriptionUpsertBody) => {
    await createSubscriptionTrigger(orgId, body);
    await invalidate();
  };
  const patch = async (instanceId: string, body: SubscriptionUpsertBody) => {
    await patchSubscriptionTrigger(orgId, instanceId, body);
    await invalidate();
  };
  const remove = async (instanceId: string) => {
    await deleteOrgAddonTrigger(orgId, PLATFORM_TRIGGER_ADDON_ID, instanceId);
    await invalidate();
  };
  const setEnabled = async (instanceId: string, enabled: boolean) => {
    await setOrgAddonTriggerEnabled(orgId, PLATFORM_TRIGGER_ADDON_ID, instanceId, enabled);
    await invalidate();
  };
  return { create, patch, remove, setEnabled };
}
