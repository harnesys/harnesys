import type { Driver } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import {
  hasUnresolvedEndpoint,
  persistedApiUrl,
} from '@/features/manage-project-settings/ui/provider-endpoint';
import { OnboardingProviderConnect } from '@/features/onboarding';
import { WIZARD_STEP_HINTS } from '@/features/onboarding/model/onboarding-copy';
import { wizardRail } from '@/features/onboarding/model/onboarding-steps';
import { useOnboardingWizard } from '@/features/onboarding/model/use-onboarding-progress';
import { nextWizardRoute } from '@/features/onboarding/model/wizard-route';
import { OnboardingShell } from '@/features/onboarding/ui/onboarding-shell';
import { catalogQuery, createProvider } from '@/shared/api';
import { providersQueryKeyFor } from '@/shared/api/providers';
import { studioPath } from '@/shared/config/routes';

export function OnboardingProviderPage() {
  const { orgId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const fromBack = (location.state as { fromBack?: boolean } | null)?.fromBack === true;
  const queryClient = useQueryClient();
  const catalog = useQuery(catalogQuery).data;
  const wizard = useOnboardingWizard(orgId);
  const [draft, setDraft] = useState<{
    name: string;
    driver: Driver;
    apiUrl: string;
    apiKey: string;
  }>({ name: '', driver: 'openai', apiUrl: '', apiKey: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = catalog?.drivers.find((item) => item.id === draft.driver);

  if (!orgId) {
    return <Navigate to={studioPath.onboardingChoose} replace />;
  }
  if (!fromBack && wizard.ready && wizard.wizard.provider) {
    return <Navigate to={nextWizardRoute(orgId, wizard.wizard, 'provider')} replace />;
  }
  const rail = wizardRail(wizard.ready ? wizard.wizard : null, 'provider');

  const connect = async () => {
    if (!orgId) {
      return;
    }
    const trimmed = draft.name.trim();
    if (!trimmed) {
      setError('Name is required');
      return;
    }
    const endpointUrl = persistedApiUrl(
      selected?.endpoints ?? [],
      selected?.defaultUrl ?? '',
      draft.apiUrl,
    );
    if (hasUnresolvedEndpoint(endpointUrl)) {
      setError('Enter your Workspace ID to complete the endpoint URL');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const key = draft.apiKey.trim();
      await createProvider(orgId, {
        name: trimmed,
        driver: draft.driver,
        ...(endpointUrl ? { apiUrl: endpointUrl } : {}),
        ...(key ? { apiKey: key } : {}),
        enabled: true,
      });
      await queryClient.invalidateQueries({ queryKey: providersQueryKeyFor(orgId) });
      void navigate(studioPath.onboardingModels(orgId), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OnboardingShell
      testId="onboarding-provider"
      steps={rail.labels}
      currentStep={rail.currentStep}
      hint={WIZARD_STEP_HINTS.provider}
    >
      <div className="mx-auto w-full max-w-lg">
        <OnboardingProviderConnect
          catalog={catalog}
          draft={draft}
          busy={busy}
          error={error}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          onSubmit={() => void connect()}
          onBack={() => {
            void navigate(studioPath.onboardingChoose, {
              replace: true,
              state: { fromBack: true },
            });
          }}
          onContinue={
            wizard.ready && wizard.wizard.provider
              ? () => {
                  void navigate(studioPath.onboardingModels(orgId), { replace: true });
                }
              : undefined
          }
        />
      </div>
    </OnboardingShell>
  );
}
