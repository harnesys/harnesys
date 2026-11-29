import { useQueryClient } from '@tanstack/react-query';
import { deskAutomationsQueryKey } from '@/features/desk';
import { findIntegrationUi } from '@/integrations/registry';
import type { AutomationConfigInput } from '@/integrations/types';
import { PLATFORM_TRIGGER_ADDON_ID } from '@/shared/api/subscriptions';
import { openAddonTriggerConfigDialog } from '../ui/addon-trigger-config-dialog';
import { openSubscriptionEditorDialog } from '../ui/subscription-editor-dialog';

export function useAutomationConfig(): (input: AutomationConfigInput) => Promise<void> {
  const queryClient = useQueryClient();
  return async (input: AutomationConfigInput): Promise<void> => {
    if (input.integrationId === PLATFORM_TRIGGER_ADDON_ID) {
      await openSubscriptionEditorDialog({
        orgId: input.scopeId,
        agents: input.agents,
        instanceId: input.automation?.id ?? null,
      });
    } else if (input.source === 'addon') {
      await openAddonTriggerConfigDialog({
        orgId: input.scopeId,
        addonId: input.integrationId,
        kind: input.kind,
        agents: input.agents,
        automation: input.automation,
      });
    } else {
      const entry = findIntegrationUi(input.integrationId)?.automationKinds[input.kind];
      if (!entry) {
        return;
      }
      await entry.openConfig(input);
    }
    void queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(input.scopeId) });
  };
}
