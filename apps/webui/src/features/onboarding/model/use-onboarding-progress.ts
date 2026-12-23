import type { ProviderPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { deskAgentsQuery } from '@/features/desk/model/desk-queries';
import { providersQuery } from '@/shared/api/providers';
import { type OnboardingWizardState, wizardStateFrom } from './onboarding-progress';

export function useOnboardingWizard(orgId: string | null | undefined): {
  ready: boolean;
  wizard: OnboardingWizardState;
  providers: ProviderPublic[];
} {
  const scopeId = orgId ?? '';
  const providers = useQuery(providersQuery(scopeId));
  const agents = useQuery(deskAgentsQuery(scopeId));
  const ready = providers.isSuccess && agents.isSuccess;
  return {
    ready,
    providers: providers.data ?? [],
    wizard: wizardStateFrom({
      providers: providers.data ?? [],
      agentCount: agents.data?.items.length ?? 0,
    }),
  };
}
