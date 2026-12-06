import { PLATFORM_TRIGGER_OWNER } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { deskAutomationsQueryKey } from '@/features/desk';
import {
  deleteOrgAddonTrigger,
  orgAddonDetailQueryKey,
  setOrgAddonTriggerEnabled,
} from '@/shared/api/addons';

export interface SubscriptionActions {
  remove: (instanceId: string) => Promise<void>;
  setEnabled: (instanceId: string, enabled: boolean) => Promise<void>;
  invalidate: () => Promise<void>;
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
        queryKey: orgAddonDetailQueryKey(orgId, PLATFORM_TRIGGER_OWNER),
      }),
      queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
    ]);
  };
  const remove = async (instanceId: string) => {
    await deleteOrgAddonTrigger(orgId, PLATFORM_TRIGGER_OWNER, instanceId);
    await invalidate();
  };
  const setEnabled = async (instanceId: string, enabled: boolean) => {
    await setOrgAddonTriggerEnabled(orgId, PLATFORM_TRIGGER_OWNER, instanceId, enabled);
    await invalidate();
  };
  return { remove, setEnabled, invalidate };
}
