import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { toolOperationsFor, toolSideEffectFor } from '../../ports/tools.ts';
import { createDashboardTools } from './create-dashboard-tools.ts';
import type { DashboardsPackPort } from './port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};
const CTX: ToolContext = { cwd: '/tmp', paths: { allow: [] } };

class FakeDashboards implements DashboardsPackPort {
  calls: Array<Record<string, unknown>> = [];
  async catalog(orgId: string) {
    this.calls.push({ method: 'catalog', orgId });
    return { items: [] };
  }
  async widgetTemplates(orgId: string) {
    this.calls.push({ method: 'widgetTemplates', orgId });
    return { items: [] };
  }
  async createDashboard(orgId: string, name: string) {
    this.calls.push({ method: 'create', orgId, name });
    return { id: 'dash-1' };
  }
  async listDashboards(orgId: string) {
    this.calls.push({ method: 'list', orgId });
    return {
      items: [
        {
          id: 'dash-1',
          orgId,
          name: 'Ops',
          color: null,
          icon: 'layout-dashboard',
          widgetCount: 0,
          archivedAt: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
  }
  async getDashboard(orgId: string, dashboardId: string) {
    this.calls.push({ method: 'get', orgId, dashboardId });
    return {
      id: dashboardId,
      orgId,
      name: 'Ops',
      color: null,
      icon: 'layout-dashboard',
      widgets: [],
      archivedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
  }
  async updateDashboard(orgId: string, dashboardId: string, name: string) {
    this.calls.push({ method: 'update', orgId, dashboardId, name });
  }
  async deleteDashboard(orgId: string, dashboardId: string) {
    this.calls.push({ method: 'delete', orgId, dashboardId });
  }
  async createWidget(..._args: unknown[]) {
    return { widgetId: 'widget-1' };
  }
  async updateWidget(..._args: unknown[]) {}
  async deleteWidget(..._args: unknown[]) {}
  async updateLayout(..._args: unknown[]) {}
  async activateWidget(..._args: unknown[]) {}
  async testSource(..._args: unknown[]) {
    return { ok: true };
  }
}

function dashboardTool() {
  const port = new FakeDashboards();
  const tool = createDashboardTools({
    dashboards: port,
    resolveScope: () => SCOPE,
  }).find((entry) => entry.name === 'dashboard');
  if (tool === undefined) {
    throw new Error('dashboard missing');
  }
  return { tool, port };
}

describe('dashboard resource tool', () => {
  test('list, get, create, update and delete forward their parameters', async () => {
    const { tool, port } = dashboardTool();
    expect(await tool.execute({ action: 'list' }, CTX)).toMatchObject({
      items: [{ id: 'dash-1' }],
    });
    expect(await tool.execute({ action: 'get', dashboardId: 'dash-1' }, CTX)).toMatchObject({
      id: 'dash-1',
    });
    expect(await tool.execute({ action: 'create', name: 'Ops' }, CTX)).toEqual({ id: 'dash-1' });
    expect(
      await tool.execute({ action: 'update', dashboardId: 'dash-1', name: 'SLO' }, CTX),
    ).toEqual({
      ok: true,
      dashboardId: 'dash-1',
    });
    expect(await tool.execute({ action: 'delete', dashboardId: 'dash-1' }, CTX)).toEqual({
      ok: true,
      dashboardId: 'dash-1',
    });
    expect(port.calls).toEqual([
      { method: 'list', orgId: 'org-1' },
      { method: 'get', orgId: 'org-1', dashboardId: 'dash-1' },
      { method: 'create', orgId: 'org-1', name: 'Ops' },
      { method: 'update', orgId: 'org-1', dashboardId: 'dash-1', name: 'SLO' },
      { method: 'delete', orgId: 'org-1', dashboardId: 'dash-1' },
    ]);
  });

  test('read actions are read; mutating actions are write', () => {
    const { tool } = dashboardTool();
    expect(toolSideEffectFor(tool, { action: 'list' })).toBe('read');
    expect(toolSideEffectFor(tool, { action: 'get', dashboardId: 'd' })).toBe('read');
    for (const input of [
      { action: 'create', name: 'Ops' },
      { action: 'update', dashboardId: 'd', name: 'Ops' },
      { action: 'delete', dashboardId: 'd' },
    ]) {
      expect(toolSideEffectFor(tool, input)).toBe('write');
      expect(toolOperationsFor(tool, input)).toEqual(['write']);
    }
    expect(toolOperationsFor(tool, { action: 'list' })).toEqual(['read']);
    expect(toolOperationsFor(tool, { action: 'get', dashboardId: 'd' })).toEqual(['read']);
  });

  test('schema validates action, name bounds and unknown properties', () => {
    const { tool } = dashboardTool();
    expect(validateToolInput(tool.input, { action: 'list' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'create', name: 'Ops' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(tool.input, {}).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'create', name: '' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'create', name: 'x'.repeat(121) }).ok).toBe(
      false,
    );
    expect(validateToolInput(tool.input, { action: 'list', extra: true }).ok).toBe(false);
  });

  test('handler rejects unknown actions and missing per-action fields with valid actions', async () => {
    const { tool, port } = dashboardTool();
    expect(await tool.execute({ action: 'bogus' }, CTX)).toEqual({
      error:
        'unknown action: "bogus"; valid actions: create, list, get, update, delete. Use action "list" or "get" to read dashboards, "create" with name to create one, "update" with dashboardId and name to rename it, or "delete" with dashboardId to remove it.',
    });
    expect(await tool.execute({ action: 'create' }, CTX)).toEqual({
      error: 'action "create" requires name (1..120 characters).',
    });
    expect(await tool.execute({ action: 'get' }, CTX)).toEqual({
      error:
        'action "get" requires dashboardId (from dashboard action "list"); call dashboard with action "list" to find a dashboard, then retry with a valid dashboardId.',
    });
    expect(await tool.execute({ action: 'update', dashboardId: 'dash-1' }, CTX)).toEqual({
      error: 'action "update" requires name (1..120 characters).',
    });
    expect(await tool.execute({ action: 'delete' }, CTX)).toEqual({
      error:
        'action "delete" requires dashboardId (from dashboard action "list"); call dashboard with action "list" to find a dashboard, then retry with a valid dashboardId.',
    });
    expect(port.calls).toEqual([]);
  });
});
