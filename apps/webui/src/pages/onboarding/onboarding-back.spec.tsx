import { describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router';
import { deskAgentsQuery } from '@/features/desk/model/desk-queries';
import { OrgProvider } from '@/features/switch-org/org-context';
import { providersQuery } from '@/shared/api/providers';
import { ThemeProvider } from '@/shared/ui/theme-provider';
import { OnboardingModelsPage } from './models-page';
import { OnboardingPresetsPage } from './presets-page';
import { OnboardingProviderPage } from './provider-page';

function seededClient(orgId: string): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(
    [...providersQuery(orgId).queryKey],
    [
      {
        id: 'prov-1',
        name: 'OpenAI',
        driver: 'openai',
        apiUrl: 'https://api.openai.com/v1',
        enabled: true,
        hasApiKey: true,
        models: [
          {
            id: 'model-1',
            name: 'gpt-4o',
            kind: 'chat',
            missing: false,
            efforts: [],
            verified: true,
          },
        ],
      },
    ],
  );
  client.setQueryData([...deskAgentsQuery(orgId).queryKey], {
    items: [{ id: 'agent-1', name: 'Assistant' }],
  });
  return client;
}

function renderWithProviders(
  client: QueryClient,
  initialEntry: { pathname: string; state?: unknown },
  routes: ReactNode,
): string {
  return renderToStaticMarkup(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <OrgProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>{routes}</Routes>
          </MemoryRouter>
        </OrgProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('Onboarding Back navigation preserves step without redirect bounce', () => {
  test('OnboardingProviderPage renders provider step and Continue when navigated with fromBack', () => {
    const client = seededClient('org-1');
    const markup = renderWithProviders(
      client,
      { pathname: '/onboarding/org-1/provider', state: { fromBack: true } },
      <>
        <Route path="/onboarding/:orgId/provider" element={<OnboardingProviderPage />} />
        <Route path="/onboarding/:orgId/models" element={<div>MODELS_REDIRECT</div>} />
        <Route path="/org/:orgId/desk" element={<div>DESK_REDIRECT</div>} />
      </>,
    );

    expect(markup).toContain('data-testid="onboarding-provider"');
    expect(markup).toContain('data-testid="onboarding-provider-continue"');
    expect(markup).not.toContain('MODELS_REDIRECT');
  });

  test('OnboardingModelsPage renders models step when navigated with fromBack', () => {
    const client = seededClient('org-1');
    const markup = renderWithProviders(
      client,
      { pathname: '/onboarding/org-1/models', state: { fromBack: true } },
      <>
        <Route path="/onboarding/:orgId/models" element={<OnboardingModelsPage />} />
        <Route path="/onboarding/:orgId/presets" element={<div>PRESETS_REDIRECT</div>} />
      </>,
    );

    expect(markup).toContain('data-testid="onboarding-models"');
    expect(markup).not.toContain('PRESETS_REDIRECT');
  });

  test('OnboardingPresetsPage renders presets step when navigated with fromBack', () => {
    const client = seededClient('org-1');
    const markup = renderWithProviders(
      client,
      { pathname: '/onboarding/org-1/presets', state: { fromBack: true } },
      <>
        <Route path="/onboarding/:orgId/presets" element={<OnboardingPresetsPage />} />
        <Route path="/org/:orgId/desk" element={<div>DESK_REDIRECT</div>} />
      </>,
    );

    expect(markup).toContain('data-testid="onboarding-presets"');
    expect(markup).not.toContain('DESK_REDIRECT');
  });
});
