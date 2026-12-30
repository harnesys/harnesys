import { definePack } from '../../domain/pack.ts';
import { createCatalogTools } from './create-catalog-tools.ts';
import { createDashboardTools } from './create-dashboard-tools.ts';
import { createWidgetTools } from './create-widget-tools.ts';
import type { DashboardsPackPort } from './port.ts';
import { dashboardWidgetAuthoringSkill } from './widget-authoring-skill.ts';

export interface DashboardsPackPorts {
  dashboards: DashboardsPackPort;
}

export const dashboardsCapability = definePack<DashboardsPackPorts, Record<string, unknown>>({
  name: 'dashboards',
  version: '1.0.0',
  description:
    'Dashboards: dashboard / dashboard_catalog_get / dashboard_template / dashboard_widget',
  icon: 'layout-dashboard',
  meta: {
    tools: [
      {
        name: 'dashboard',
        description:
          'Dashboards by action: list (id, name, widget counts), get (full detail with widgets), create (name, returns id), update (rename), delete (destructive, removes widgets).',
      },
      {
        name: 'dashboard_catalog_get',
        description:
          'Org API catalog for widget sources: method, path template, query and response JSON Schema.',
      },
      {
        name: 'dashboard_template',
        description:
          'Starter widget templates by action: list (id, title, suggested rect, counts) or get (full WidgetDoc with org id substituted).',
      },
      {
        name: 'dashboard_widget',
        description:
          'Dashboard widgets by action: create (rect + doc, lands as draft), update (rect and/or doc), validate (dry-run a WidgetDoc: { ok, issues }), delete (removes a widget), move (batch-move on the 8 px grid), test (dry-run a source definition: validates url/headers/vault secrets).',
      },
    ],
    skills: ['dashboards-widget-authoring'],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: [
      ...createDashboardTools({ dashboards: ctx.ports.dashboards, resolveScope: () => ctx.scope }),
      ...createCatalogTools({
        dashboards: ctx.ports.dashboards,
        resolveScope: () => ctx.scope,
      }),
      ...createWidgetTools({ dashboards: ctx.ports.dashboards, resolveScope: () => ctx.scope }),
    ],
    skills: [dashboardWidgetAuthoringSkill],
  }),
});
