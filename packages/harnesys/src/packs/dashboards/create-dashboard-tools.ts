import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import type { DashboardsPackPort } from './port.ts';

export interface DashboardToolsDeps {
  dashboards: DashboardsPackPort;
  resolveScope: () => CapabilityScope;
}

export const DASHBOARD_ACTIONS = ['create', 'list', 'get', 'update', 'delete'] as const;
export type DashboardAction = (typeof DASHBOARD_ACTIONS)[number];

const READ_ACTIONS: readonly DashboardAction[] = ['list', 'get'];

interface DashboardToolInput {
  action?: unknown;
  dashboardId?: string;
  name?: string;
}

type ParsedDashboardAction =
  | { action: 'list' }
  | { action: 'create'; name: string }
  | { action: 'get'; dashboardId: string }
  | { action: 'update'; dashboardId: string; name: string }
  | { action: 'delete'; dashboardId: string };

function isDashboardAction(value: unknown): value is DashboardAction {
  return typeof value === 'string' && (DASHBOARD_ACTIONS as readonly unknown[]).includes(value);
}

function isReadAction(action: unknown): boolean {
  return isDashboardAction(action) && READ_ACTIONS.includes(action);
}

function invalidActionError(action: unknown): string {
  return `unknown action: ${JSON.stringify(action)}; valid actions: ${DASHBOARD_ACTIONS.join(', ')}. Use action "list" or "get" to read dashboards, "create" with name to create one, "update" with dashboardId and name to rename it, or "delete" with dashboardId to remove it.`;
}

function requireDashboardId(action: DashboardAction, dashboardId: unknown): string | Error {
  if (typeof dashboardId !== 'string' || dashboardId.length === 0) {
    return new Error(
      `action "${action}" requires dashboardId (from dashboard action "list"); call dashboard with action "list" to find a dashboard, then retry with a valid dashboardId.`,
    );
  }
  return dashboardId;
}

function requireName(action: DashboardAction, name: unknown): string | Error {
  if (typeof name !== 'string' || name.length < 1 || name.length > 120) {
    return new Error(`action "${action}" requires name (1..120 characters).`);
  }
  return name;
}

function parseDashboardAction(raw: unknown): ParsedDashboardAction | Error {
  const input = (raw ?? {}) as DashboardToolInput;
  const action = input.action;
  if (!isDashboardAction(action)) {
    return new Error(invalidActionError(action));
  }
  if (action === 'list') {
    return { action };
  }
  if (action === 'create') {
    const name = requireName(action, input.name);
    return name instanceof Error ? name : { action, name };
  }
  const dashboardId = requireDashboardId(action, input.dashboardId);
  if (dashboardId instanceof Error) {
    return dashboardId;
  }
  if (action === 'get' || action === 'delete') {
    return { action, dashboardId };
  }
  const name = requireName(action, input.name);
  return name instanceof Error ? name : { action, dashboardId, name };
}

export function createDashboardTools(deps: DashboardToolsDeps): ToolDefinition[] {
  return [
    tool('dashboard', {
      group: 'dashboards',
      description:
        'Read and manage dashboards of this org by action. action "list" lists dashboards with id, name and widget counts; action "get" (dashboardId) returns full detail: widgets with pixel rects, docs (sources, transform, config) and draft/active status; action "create" (name 1..120 chars) creates an empty dashboard and returns { id }; action "update" (dashboardId, name) renames it and returns { ok, dashboardId }; action "delete" (dashboardId) removes the dashboard and all its widgets (destructive and irreversible; confirm with the user first), returning { ok, dashboardId }. Use dashboard_widget_* to edit widgets. `list` and `get` are reads; create, update and delete are writes.',
      operations: ['read', 'write'],
      operationsFor: (input) =>
        isReadAction((input as DashboardToolInput | undefined)?.action) ? ['read'] : ['write'],
      sideEffect: 'write',
      sideEffectFor: (input) =>
        isReadAction((input as DashboardToolInput | undefined)?.action) ? 'read' : 'write',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...DASHBOARD_ACTIONS],
            description:
              'list = list org dashboards (read); get = one dashboard with widgets (read, needs dashboardId); create = new empty dashboard (write, needs name); update = rename dashboard (write, needs dashboardId and name); delete = delete dashboard and its widgets (write, destructive, needs dashboardId).',
          },
          dashboardId: {
            type: 'string',
            description:
              'Dashboard id from dashboard action "list". Required for get, update and delete.',
          },
          name: {
            type: 'string',
            minLength: 1,
            maxLength: 120,
            description: 'Dashboard name (1..120 chars). Required for create and update.',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute: async (raw) => {
        const parsed = parseDashboardAction(raw);
        if (parsed instanceof Error) {
          return { error: parsed.message };
        }
        const scope = deps.resolveScope();
        switch (parsed.action) {
          case 'list':
            return await deps.dashboards.listDashboards(scope.orgId);
          case 'create':
            return await deps.dashboards.createDashboard(scope.orgId, parsed.name);
          case 'get':
            return await deps.dashboards.getDashboard(scope.orgId, parsed.dashboardId);
          case 'update':
            await deps.dashboards.updateDashboard(scope.orgId, parsed.dashboardId, parsed.name);
            return { ok: true, dashboardId: parsed.dashboardId };
          case 'delete':
            await deps.dashboards.deleteDashboard(scope.orgId, parsed.dashboardId);
            return { ok: true, dashboardId: parsed.dashboardId };
        }
      },
    }),
  ];
}
