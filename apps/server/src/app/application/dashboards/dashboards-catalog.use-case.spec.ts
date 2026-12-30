import { describe, expect, test } from 'bun:test';
import { AddonDashboardCatalogPort } from '../../domain/addons/ports/dashboard-catalog.port.ts';
import { GetDashboardsCatalogUseCase } from './get-dashboards-catalog.use-case.ts';
import { ListDashboardTemplatesUseCase } from './list-dashboard-templates.use-case.ts';

class FakeAddonCatalog extends AddonDashboardCatalogPort {
  list(orgId: string) {
    if (orgId !== 'org-1') {
      return [];
    }
    return [
      {
        addonId: 'acme.scheduler',
        entryId: 'schedules',
        label: 'Scheduled runs',
        description: 'Next and last runs',
        method: 'GET' as const,
        path: '/schedules',
        refreshTopics: ['automations-changed'],
        responseSchema: { type: 'object' },
        templates: [
          {
            addonId: 'acme.scheduler',
            templateId: 'scheduled-runs',
            title: 'Scheduled runs',
            description: 'Table of schedules',
            rect: { x: 0, y: 0, w: 408, h: 320 },
            doc: {
              schemaVersion: 1,
              title: 'Scheduled runs',
              state: {},
              sources: [],
              derived: {},
              items: [],
            },
          },
        ],
      },
    ];
  }
}

describe('dashboard catalog with add-on contributions', () => {
  test('merges add-on entries with a namespaced id and mounted route path', () => {
    const useCase = new GetDashboardsCatalogUseCase(new FakeAddonCatalog());
    const org1 = useCase.execute('org-1');
    const addonEntry = org1.items.find((entry) => entry.id === 'acme.scheduler:schedules');
    expect(addonEntry).toMatchObject({
      method: 'GET',
      path: '/orgs/:orgId/addons/acme.scheduler/r/schedules',
      invalidatedBy: ['automations-changed'],
    });
    expect(org1.items.some((entry) => entry.id === 'inbox')).toBe(true);
    const org2 = useCase.execute('org-2');
    expect(org2.items.some((entry) => entry.id.startsWith('acme.scheduler:'))).toBe(false);
  });

  test('lists core and add-on templates with a namespaced template id', () => {
    const useCase = new ListDashboardTemplatesUseCase(new FakeAddonCatalog());
    const templates = useCase.execute('org-1').items;
    expect(templates.some((template) => template.id === 'proactive-pulse')).toBe(true);
    expect(templates.some((template) => template.id === 'acme.scheduler:scheduled-runs')).toBe(
      true,
    );
    expect(
      useCase.execute('org-2').items.some((template) => template.id.startsWith('acme.scheduler:')),
    ).toBe(false);
  });
});
