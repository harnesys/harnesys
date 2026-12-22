import { describe, expect, test } from 'bun:test';
import type { JsonValue, WidgetDoc } from '@harnesys/contracts';
import { DashboardNotFoundException } from '../../domain/dashboards/dashboard.error.ts';
import type {
  DashboardInsert,
  DashboardLayoutItemInput,
  DashboardListOptions,
  DashboardPatch,
  DashboardRecord,
  DashboardWidgetInsert,
  DashboardWidgetPatch,
  DashboardWidgetRecord,
} from '../../domain/dashboards/dashboard.ts';
import { DashboardStorePort } from '../../domain/dashboards/dashboard-store.port.ts';
import { DashboardsNotifierPort } from '../../domain/dashboards/dashboards-notifier.port.ts';
import { GetDashboardUseCase } from './get-dashboard.use-case.ts';
import { ListDashboardsUseCase } from './list-dashboards.use-case.ts';
import { SetDashboardArchiveUseCase } from './set-dashboard-archive.use-case.ts';
import { UpdateDashboardUseCase } from './update-dashboard.use-case.ts';

interface ChangedCall {
  orgId: string;
  dashboardId: string;
  reason: string;
  payload?: Record<string, unknown>;
}

const NOW = '2026-01-01T00:00:00.000Z';
const ORG_ID = 'org-1';

const widgetDoc: WidgetDoc = {
  schemaVersion: 1,
  title: 'Metrics',
  primitive: 'custom',
  state: {},
  sources: [],
  derived: {},
  items: [],
  config: {},
};

class RecordingDashboardsNotifier extends DashboardsNotifierPort {
  readonly calls: ChangedCall[] = [];

  override changed(
    orgId: string,
    dashboardId: string,
    reason: string,
    payload?: Record<string, unknown>,
  ): void {
    this.calls.push({ orgId, dashboardId, reason, ...(payload ? { payload } : {}) });
  }
}

function dashboardRecord(id: string, name: string, archivedAt: string | null = null) {
  const base = { orgId: ORG_ID, id, name, color: null, icon: 'layout-dashboard', archivedAt };
  return { ...base, createdAt: NOW, updatedAt: NOW } satisfies DashboardRecord;
}

function widgetRecord(id: string, dashboardId: string): DashboardWidgetRecord {
  return {
    orgId: ORG_ID,
    id,
    dashboardId,
    rect: { x: 0, y: 0, w: 320, h: 200 },
    doc: widgetDoc,
    status: 'active',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function unsupported(): Promise<never> {
  return Promise.reject(new Error('not implemented'));
}

class InMemoryDashboardStore extends DashboardStorePort {
  private readonly dashboards: Map<string, DashboardRecord>;
  private readonly widgets: DashboardWidgetRecord[];

  constructor(initial: DashboardRecord[], widgets: DashboardWidgetRecord[] = []) {
    super();
    this.dashboards = new Map(initial.map((item) => [item.id, item] as const));
    this.widgets = [...widgets];
  }

  override list(orgId: string, options?: DashboardListOptions) {
    return Promise.resolve(
      [...this.dashboards.values()]
        .filter((item) => item.orgId === orgId)
        .filter((item) => options?.includeArchived === true || item.archivedAt === null)
        .map((item) => ({
          ...item,
          widgetCount: this.widgets.filter((widget) => widget.dashboardId === item.id).length,
        })),
    );
  }

  override findDashboard(orgId: string, dashboardId: string) {
    const found = this.dashboards.get(dashboardId);
    return Promise.resolve(found?.orgId === orgId ? found : undefined);
  }

  override updateDashboard(orgId: string, dashboardId: string, patch: DashboardPatch) {
    const found = this.dashboards.get(dashboardId);
    if (!found || found.orgId !== orgId) {
      return Promise.resolve(undefined);
    }
    const updated: DashboardRecord = {
      ...found,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {}),
      ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
      ...(patch.archivedAt !== undefined ? { archivedAt: patch.archivedAt } : {}),
      updatedAt: patch.updatedAt,
    };
    this.dashboards.set(dashboardId, updated);
    return Promise.resolve(updated);
  }

  override setArchived(orgId: string, dashboardId: string, archived: boolean) {
    const found = this.dashboards.get(dashboardId);
    if (!found || found.orgId !== orgId) {
      return Promise.resolve(undefined);
    }
    const updated: DashboardRecord = {
      ...found,
      archivedAt: archived ? (found.archivedAt ?? NOW) : null,
      updatedAt: NOW,
    };
    this.dashboards.set(dashboardId, updated);
    return Promise.resolve(updated);
  }

  override listWidgets(orgId: string, dashboardId: string) {
    return Promise.resolve(
      this.widgets.filter((widget) => widget.orgId === orgId && widget.dashboardId === dashboardId),
    );
  }

  override insertDashboard(_rec: DashboardInsert) {
    return unsupported();
  }

  override deleteDashboard(_orgId: string, _dashboardId: string) {
    return unsupported();
  }

  override findWidget(_orgId: string, _dashboardId: string, _widgetId: string) {
    return unsupported();
  }

  override insertWidget(_rec: DashboardWidgetInsert) {
    return unsupported();
  }

  override updateWidget(
    _orgId: string,
    _dashboardId: string,
    _widgetId: string,
    _patch: DashboardWidgetPatch,
  ) {
    return unsupported();
  }

  override deleteWidget(_orgId: string, _dashboardId: string, _widgetId: string) {
    return unsupported();
  }

  override updateLayout(
    _orgId: string,
    _dashboardId: string,
    _items: DashboardLayoutItemInput[],
    _updatedAt: string,
  ) {
    return unsupported();
  }

  override readWidgetState(_orgId: string, _widgetId: string) {
    return unsupported();
  }

  override writeWidgetState(
    _orgId: string,
    _widgetId: string,
    _state: Record<string, JsonValue>,
    _updatedAt: string,
  ) {
    return unsupported();
  }
}

function makeStore(initial: DashboardRecord[], widgets: DashboardWidgetRecord[] = []) {
  return new InMemoryDashboardStore(initial, widgets);
}

describe('dashboard archive use cases', () => {
  test('list use case default excludes archived and includeArchived returns all', async () => {
    const store = makeStore([
      dashboardRecord('dash-1', 'Ops', NOW),
      dashboardRecord('dash-2', 'Other'),
    ]);
    const useCase = new ListDashboardsUseCase(store);

    const active = await useCase.execute({ orgId: ORG_ID });
    expect(active.items.map((item) => item.id)).toEqual(['dash-2']);
    expect(active.items[0]?.archivedAt).toBeNull();

    const all = await useCase.execute({ orgId: ORG_ID, includeArchived: true });
    expect(all.items.map((item) => item.id)).toEqual(['dash-1', 'dash-2']);
    expect(all.items.find((item) => item.id === 'dash-1')?.archivedAt).toBe(NOW);
  });

  test('set archive use case emits dashboard.updated with detail and loads widgets', async () => {
    const store = makeStore(
      [dashboardRecord('dash-1', 'Ops')],
      [widgetRecord('widget-1', 'dash-1')],
    );
    const notifier = new RecordingDashboardsNotifier();
    const useCase = new SetDashboardArchiveUseCase(store, notifier);

    const archived = await useCase.execute({
      orgId: ORG_ID,
      dashboardId: 'dash-1',
      archived: true,
    });
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.widgets.map((widget) => widget.id)).toEqual(['widget-1']);
    expect(notifier.calls).toHaveLength(1);
    expect(notifier.calls[0]).toMatchObject({
      orgId: ORG_ID,
      dashboardId: 'dash-1',
      reason: 'dashboard.updated',
      payload: { dashboard: archived },
    });

    const unarchived = await useCase.execute({
      orgId: ORG_ID,
      dashboardId: 'dash-1',
      archived: false,
    });
    expect(unarchived.archivedAt).toBeNull();
    expect(notifier.calls[1]).toMatchObject({
      reason: 'dashboard.updated',
      payload: { dashboard: unarchived },
    });
  });

  test('set archive use case throws for missing dashboards and archived ones stay readable', async () => {
    const store = makeStore([dashboardRecord('dash-1', 'Ops')]);
    const notifier = new RecordingDashboardsNotifier();
    const useCase = new SetDashboardArchiveUseCase(store, notifier);
    await useCase.execute({ orgId: ORG_ID, dashboardId: 'dash-1', archived: true });

    await expect(
      useCase.execute({ orgId: ORG_ID, dashboardId: 'missing', archived: true }),
    ).rejects.toBeInstanceOf(DashboardNotFoundException);

    const detail = await new GetDashboardUseCase(store).execute({
      orgId: ORG_ID,
      dashboardId: 'dash-1',
    });
    expect(detail.archivedAt).not.toBeNull();

    const updated = await new UpdateDashboardUseCase(store, notifier).execute({
      orgId: ORG_ID,
      dashboardId: 'dash-1',
      body: { name: 'Renamed' },
    });
    expect(updated.name).toBe('Renamed');
    expect(updated.archivedAt).toBe(detail.archivedAt);
  });
});
