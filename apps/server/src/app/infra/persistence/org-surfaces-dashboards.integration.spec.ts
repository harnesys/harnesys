import { describe, expect, test } from 'bun:test';
import { eachSurfaceDialect, NOW, seedOrg, widgetDoc } from './org-surfaces.fixture.ts';

eachSurfaceDialect((harness) => {
  describe('dashboards', () => {
    test('widget state upserts replace the stored key set', async () => {
      const orgId = await seedOrg(harness, 'dashboards');
      await harness.dashboards.insertDashboard({
        orgId,
        id: 'dash-1',
        name: 'Ops',
        color: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await harness.dashboards.insertWidget({
        orgId,
        id: 'widget-1',
        dashboardId: 'dash-1',
        rect: { x: 0, y: 0, w: 320, h: 200 },
        doc: widgetDoc(),
        status: 'active',
        createdAt: NOW,
        updatedAt: NOW,
      });
      expect((await harness.dashboards.list(orgId))[0]?.widgetCount).toBe(1);

      await harness.dashboards.writeWidgetState(orgId, 'widget-1', { a: 1, b: 2 }, NOW);
      expect(await harness.dashboards.readWidgetState(orgId, 'widget-1')).toEqual({ a: 1, b: 2 });
      await harness.dashboards.writeWidgetState(orgId, 'widget-1', { b: 3, c: 4 }, NOW);
      expect(await harness.dashboards.readWidgetState(orgId, 'widget-1')).toEqual({ b: 3, c: 4 });

      await Promise.all([
        harness.dashboards.writeWidgetState(orgId, 'widget-1', { x: 1 }, NOW),
        harness.dashboards.writeWidgetState(orgId, 'widget-1', { y: 2 }, NOW),
      ]);
      const state = await harness.dashboards.readWidgetState(orgId, 'widget-1');
      expect([JSON.stringify({ x: 1 }), JSON.stringify({ y: 2 })]).toContain(JSON.stringify(state));

      await harness.dashboards.updateLayout(
        orgId,
        'dash-1',
        [{ widgetId: 'widget-1', rect: { x: 8, y: 8, w: 96, h: 96 } }],
        NOW,
      );
      expect((await harness.dashboards.findWidget(orgId, 'dash-1', 'widget-1'))?.rect.x).toBe(8);

      expect(await harness.dashboards.deleteWidget(orgId, 'dash-1', 'widget-1')).toBe(true);
      expect(await harness.dashboards.readWidgetState(orgId, 'widget-1')).toEqual({});
      expect(await harness.dashboards.deleteDashboard(orgId, 'dash-1')).toBe(true);
      expect(await harness.dashboards.findDashboard(orgId, 'dash-1')).toBeUndefined();
    });

    test('archives and restores dashboards while filtering the default list', async () => {
      const orgId = await seedOrg(harness, 'dashboards-archive');
      const active = await harness.dashboards.insertDashboard({
        orgId,
        id: 'dash-active',
        name: 'Active',
        color: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      expect(active.archivedAt).toBeNull();
      await harness.dashboards.insertDashboard({
        orgId,
        id: 'dash-seeded-archived',
        name: 'Seeded archived',
        color: null,
        archivedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await harness.dashboards.insertWidget({
        orgId,
        id: 'widget-archive',
        dashboardId: 'dash-active',
        rect: { x: 0, y: 0, w: 320, h: 200 },
        doc: widgetDoc(),
        status: 'active',
        createdAt: NOW,
        updatedAt: NOW,
      });

      expect((await harness.dashboards.list(orgId)).map((item) => item.id)).toEqual([
        'dash-active',
      ]);

      const archived = await harness.dashboards.setArchived(orgId, 'dash-active', true);
      expect(archived?.archivedAt).not.toBeNull();
      expect((await harness.dashboards.list(orgId)).map((item) => item.id)).toEqual([]);
      expect(
        (await harness.dashboards.list(orgId, { includeArchived: true }))
          .map((item) => item.id)
          .sort(),
      ).toEqual(['dash-active', 'dash-seeded-archived']);
      expect(
        (await harness.dashboards.list(orgId, { includeArchived: true })).find(
          (item) => item.id === 'dash-active',
        )?.widgetCount,
      ).toBe(1);
      expect(await harness.dashboards.findDashboard(orgId, 'dash-active')).toMatchObject({
        archivedAt: archived?.archivedAt,
      });

      const archivedAgain = await harness.dashboards.setArchived(orgId, 'dash-active', true);
      expect(archivedAgain?.archivedAt).toBe(archived?.archivedAt);

      const restored = await harness.dashboards.setArchived(orgId, 'dash-active', false);
      expect(restored?.archivedAt).toBeNull();
      expect((await harness.dashboards.list(orgId)).map((item) => item.id)).toEqual([
        'dash-active',
      ]);

      expect(await harness.dashboards.setArchived(orgId, 'missing', true)).toBeUndefined();

      expect(await harness.dashboards.deleteDashboard(orgId, 'dash-active')).toBe(true);
      expect(
        (await harness.dashboards.list(orgId, { includeArchived: true })).map((item) => item.id),
      ).toEqual(['dash-seeded-archived']);
    });
  });
});
