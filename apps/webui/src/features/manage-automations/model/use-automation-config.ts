import { useQueryClient } from '@tanstack/react-query';
import { topLevelAgents } from '@/entities/agent';
import { deskAutomationsQueryKey } from '@/features/desk';
import { findIntegrationUi } from '@/integrations/registry';
import type { AutomationConfigInput } from '@/integrations/types';
import { openAddonTriggerConfigDialog } from '../ui/addon-trigger-config-dialog';

export function useAutomationConfig(): (input: AutomationConfigInput) => Promise<void> {
  const queryClient = useQueryClient();
  return async (input: AutomationConfigInput): Promise<void> => {
    const scopedInput = { ...input, agents: topLevelAgents(input.agents) };
    if (scopedInput.source === 'addon') {
      await openAddonTriggerConfigDialog({
        orgId: scopedInput.scopeId,
        addonId: scopedInput.integrationId,
        kind: scopedInput.kind,
        agents: scopedInput.agents,
        automation: scopedInput.automation,
      });
    } else {
      const entry = findIntegrationUi(scopedInput.integrationId)?.automationKinds[scopedInput.kind];
      if (!entry) {
        return;
      }
      await entry.openConfig(scopedInput);
    }
    void queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(input.scopeId) });
  };
}
