import { describe, expect, test } from 'bun:test';
import { AddonManifestInvalidException } from '../../../../domain/addons/errors.ts';
import { AddonDashboardTable, DashboardFamilyModule } from './dashboard.family.ts';

const OWNER = { orgId: 'org-1', addonId: 'acme.scheduler', version: '1.0.0' };

function descriptor(overrides: Record<string, unknown> = {}) {
  return {
    id: 'schedules',
    label: 'Scheduled runs',
    description: 'Next and last runs',
    method: 'GET',
    path: '/schedules',
    refreshTopics: ['automations-changed'],
    responseSchema: {
      type: 'object',
      properties: { rows: { type: 'array', items: { type: 'object' } } },
    },
    templates: [
      {
        id: 'scheduled-runs',
        title: 'Scheduled runs',
        description: 'Table of schedules',
        rect: { x: 0, y: 0, w: 408, h: 320 },
        doc: {
          schemaVersion: 1,
          title: 'Scheduled runs',
          state: {},
          sources: [
            {
              kind: 'orgApi',
              id: 'schedules',
              method: 'GET',
              path: '/orgs/:orgId/addons/acme.scheduler/r/schedules',
            },
          ],
          derived: {},
          items: [
            {
              id: 'table',
              primitive: 'table',
              rect: { x: 0, y: 0, w: 384, h: 320 },
              props: { columns: [{ key: 'name', label: 'Name' }] },
              bindings: { rows: { ref: 'sources.schedules.rows' } },
              on: {},
            },
          ],
        },
      },
    ],
    ...overrides,
  };
}

describe('dashboard add-on family', () => {
  test('registers catalog entries and templates per org and disposes them', () => {
    const table = new AddonDashboardTable();
    const family = new DashboardFamilyModule(table);
    const parsed = family.schema(1).parse(descriptor());
    const disposable = family.register(OWNER, parsed);
    expect(table.list('org-1').map((entry) => entry.entryId)).toEqual(['schedules']);
    expect(table.list('org-2')).toEqual([]);
    disposable.dispose();
    expect(table.list('org-1')).toEqual([]);
  });

  test('rejects a template whose widget doc fails the shared guard', () => {
    const table = new AddonDashboardTable();
    const family = new DashboardFamilyModule(table);
    const bad = descriptor({
      templates: [
        {
          id: 'broken',
          title: 'Broken',
          description: '',
          rect: { x: 0, y: 0, w: 408, h: 320 },
          doc: {
            schemaVersion: 1,
            title: 'Broken',
            state: {},
            sources: [],
            derived: {},
            items: [
              {
                id: 'x',
                primitive: 'metric',
                rect: { x: 0, y: 0, w: 128, h: 64 },
                props: {},
                bindings: { value: { ref: 'sources.missing' } },
              },
            ],
          },
        },
      ],
    });
    const parsed = family.schema(1).parse(bad);
    expect(() => family.register(OWNER, parsed)).toThrow(AddonManifestInvalidException);
    expect(table.list('org-1')).toEqual([]);
  });
});
