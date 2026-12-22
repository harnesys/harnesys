import { describe, expect, test } from 'bun:test';
import { DashboardDetailSchema, DashboardSummarySchema, ListDashboardsQuerySchema } from './doc.ts';

const base = {
  id: 'dash-1',
  orgId: 'org-1',
  name: 'Ops',
  color: null,
  icon: 'layout-dashboard',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('dashboard archive contracts', () => {
  test('summary and detail default archivedAt to null', () => {
    expect(DashboardSummarySchema.parse({ ...base, widgetCount: 0 }).archivedAt).toBeNull();
    expect(DashboardDetailSchema.parse({ ...base, widgets: [] }).archivedAt).toBeNull();
  });

  test('summary and detail accept an archived timestamp and reject an empty one', () => {
    const archivedAt = '2026-01-02T00:00:00.000Z';
    expect(DashboardSummarySchema.parse({ ...base, widgetCount: 0, archivedAt }).archivedAt).toBe(
      archivedAt,
    );
    expect(DashboardDetailSchema.parse({ ...base, widgets: [], archivedAt }).archivedAt).toBe(
      archivedAt,
    );
    expect(() =>
      DashboardSummarySchema.parse({ ...base, widgetCount: 0, archivedAt: '' }),
    ).toThrow();
    expect(() => DashboardDetailSchema.parse({ ...base, widgets: [], archivedAt: '' })).toThrow();
  });

  test('list query accepts includeArchived true, false, or omitted only', () => {
    expect(ListDashboardsQuerySchema.parse({})).toEqual({});
    expect(ListDashboardsQuerySchema.parse({ includeArchived: 'true' })).toEqual({
      includeArchived: 'true',
    });
    expect(ListDashboardsQuerySchema.parse({ includeArchived: 'false' })).toEqual({
      includeArchived: 'false',
    });
    expect(() => ListDashboardsQuerySchema.parse({ includeArchived: '1' })).toThrow();
  });
});
