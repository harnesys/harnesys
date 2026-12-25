import type { WidgetRect } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import type { DashboardsPackPort } from './port.ts';
import { DOC_SCHEMA, MOVE_ITEM_RECT_SCHEMA, RECT_SCHEMA, SOURCE_SCHEMA } from './schemas.ts';
import { validateWidgetDoc } from './validate-doc.ts';

export interface WidgetToolsDeps {
  dashboards: DashboardsPackPort;
  resolveScope: () => CapabilityScope;
}

interface LayoutMoveItem {
  widgetId: string;
  rect: WidgetRect;
}

const WIDGET_ACTIONS = ['create', 'update', 'validate', 'delete', 'move', 'test'] as const;
export type WidgetAction = (typeof WIDGET_ACTIONS)[number];

const WIDGET_WRITE_ACTIONS: readonly WidgetAction[] = ['create', 'update', 'delete', 'move'];

interface WidgetToolInput {
  action: WidgetAction;
  dashboardId?: string;
  widgetId?: string;
  rect?: WidgetRect;
  doc?: Record<string, unknown>;
  items?: LayoutMoveItem[];
  source?: unknown;
}

function isWidgetAction(value: unknown): value is WidgetAction {
  return typeof value === 'string' && (WIDGET_ACTIONS as readonly string[]).includes(value);
}

function isWriteAction(action: unknown): boolean {
  return isWidgetAction(action) && WIDGET_WRITE_ACTIONS.includes(action);
}

function sideEffectForAction(action: unknown): SideEffect {
  if (action === 'validate') {
    return 'pure';
  }
  if (isWriteAction(action)) {
    return 'write';
  }
  return 'read';
}

function parseWidgetToolInput(raw: unknown): WidgetToolInput {
  const input = (raw ?? {}) as Partial<WidgetToolInput> & { action?: unknown };
  const action = input.action;
  if (!isWidgetAction(action)) {
    throw new Error(
      `unknown dashboard_widget action: ${JSON.stringify(action)}; valid actions: ${WIDGET_ACTIONS.join(', ')}`,
    );
  }
  return { ...input, action };
}

function requireDashboardId(action: WidgetAction, input: WidgetToolInput): string {
  if (typeof input.dashboardId !== 'string' || input.dashboardId.length === 0) {
    throw new Error(
      `dashboard_widget action "${action}" requires dashboardId (from dashboard action "list"); call dashboard with action "list" to find a dashboard, then retry.`,
    );
  }
  return input.dashboardId;
}

function requireWidgetId(action: 'update' | 'delete', input: WidgetToolInput): string {
  if (typeof input.widgetId !== 'string' || input.widgetId.length === 0) {
    throw new Error(
      action === 'update'
        ? 'dashboard_widget action "update" requires widgetId; read widget ids with dashboard action "get", or use action "create" to add a new widget'
        : 'dashboard_widget action "delete" requires widgetId; read widget ids with dashboard action "get"',
    );
  }
  return input.widgetId;
}

function assertValidWidgetDoc(action: 'create' | 'update', doc: Record<string, unknown>): void {
  const validation = validateToolInput(DOC_SCHEMA, doc);
  if (!validation.ok) {
    throw new Error(
      `dashboard_widget action "${action}" doc is invalid: ${validation.errors ?? 'schema validation failed'}; run dashboard_widget action "validate" with the doc to get flat { path, message } issues, fix them and retry`,
    );
  }
}

function createInputOf(input: WidgetToolInput): {
  rect: WidgetRect;
  doc: Record<string, unknown>;
} {
  const missing = (['rect', 'doc'] as const).filter((key) => input[key] === undefined);
  if (missing.length > 0) {
    throw new Error(
      `dashboard_widget action "create" requires ${missing.join(' and ')} (missing: ${missing.join(', ')}); pass dashboardId, rect and doc, or validate the doc first with dashboard_widget action "validate"`,
    );
  }
  if (input.widgetId !== undefined) {
    throw new Error(
      'dashboard_widget action "create" does not accept widgetId; omit it, or use action "update" with widgetId to edit an existing widget',
    );
  }
  return { rect: input.rect as WidgetRect, doc: input.doc as Record<string, unknown> };
}

function moveItemsOf(input: WidgetToolInput): LayoutMoveItem[] {
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) {
    throw new Error(
      'dashboard_widget action "move" requires items: a non-empty array (1..100) of { widgetId, rect } (read widget ids with dashboard action "get")',
    );
  }
  return input.items;
}

function validateDocOf(input: WidgetToolInput): Record<string, unknown> {
  const doc = input.doc;
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(
      'dashboard_widget action "validate" requires doc (a WidgetDoc object; compose one with the widget-creator skill and pass it as doc)',
    );
  }
  return doc;
}

function sourceOf(input: WidgetToolInput): unknown {
  if (input.source === undefined || input.source === null) {
    throw new Error(
      'dashboard_widget action "test" requires source (a widget source definition: orgApi or external; see dashboard_catalog_get for orgApi paths)',
    );
  }
  return input.source;
}

export function createWidgetTools(deps: WidgetToolsDeps): ToolDefinition[] {
  return [
    tool('dashboard_widget', {
      group: 'dashboards',
      description:
        'Read, author and manage dashboard widgets by action. action "create" takes { action, dashboardId, rect, doc } and creates the widget as DRAFT (status draft) for human approval in the dashboard UI. action "update" takes { action, dashboardId, widgetId, rect?, doc? } and changes its rect and/or doc (title, items, sources, transform, state, derived); a doc change to an agent-created widget sends it back to draft for human approval, while rect-only edits and human-authored widgets keep their current status. ' +
        'action "validate" takes { action, doc } and dry-runs a WidgetDoc without writing anything, returning { ok, issues: [{ path, message }] } with dot paths inside the doc; it runs the exact check create and update run (contract schema, props against the primitive descriptor, event names, binding roots, derived cycles, source param placement and callApi/source orgs), so a doc that passes here is accepted by the write path. ' +
        'action "delete" takes { action, dashboardId, widgetId } and removes the widget, returning { ok, widgetId }; use action "update" to edit it instead of removing it. ' +
        'action "move" takes { action, dashboardId, items } where items is a list of { widgetId, rect } with x ≥ 0, y ≥ 0, w ≥ 8, h ≥ 8, all multiples of 8, and applies all rects in one call, returning { ok, moved }. ' +
        'action "test" takes { action, source } and dry-runs a widget source definition without persisting it. External sources: validates the url, headers and vault secret resolution and returns the fetched payload. orgApi sources: the server cannot fetch them (the dashboard client runs them with the viewer session), so this statically checks the path against the org guard and the served catalog — ok:true returns { validated, catalogId }; compare paths with dashboard_catalog_get. On an orgApi source `method` may be omitted: the test applies the contract default GET, exactly like create. Use before embedding the source into a widget doc. ' +
        'Load the widget-creator skill (load_skill widget-creator) before composing one, run dashboard_widget action "validate" on the doc first, and validate external sources first with dashboard_widget action "test". ' +
        'Sources: orgApi with a path starting /orgs/<orgId>, or external with url/headers/secretRefs where header values reference vault entries as {{vault:name}} — never inline secrets; optional transform JS. Item `props` hold static data, `bindings` carry data in, `on` carries events out. The canvas is a free pixel grid with an 8 px step. ' +
        'IMPORTANT: created widgets land as DRAFT (status draft) and need human approval in the dashboard UI before activation; tell the user to review and approve.',
      sideEffect: 'write',
      sideEffectFor: (input) =>
        sideEffectForAction((input as { action?: unknown } | undefined)?.action),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...WIDGET_ACTIONS],
            description:
              'create adds a new widget (requires dashboardId, rect and doc); update edits an existing widget (requires dashboardId and widgetId, plus rect and/or doc); validate dry-runs a WidgetDoc (requires doc); delete removes a widget (requires dashboardId and widgetId); move batch-moves widgets (requires dashboardId and items); test dry-runs a source definition (requires source).',
          },
          dashboardId: {
            type: 'string',
            description:
              'Dashboard id from dashboard action "list". Required for create, update, delete and move.',
          },
          widgetId: {
            type: 'string',
            description:
              'Existing widget id from dashboard action "get"; required for action "update" and "delete".',
          },
          rect: RECT_SCHEMA,
          doc: {
            type: 'object',
            description:
              'WidgetDoc. For create and update it is validated against the full contract schema; for validate any shape is accepted and the tool runs the check itself, returning every violation as a flat { path, message } issue.',
          },
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            description:
              'Move items: a list of { widgetId, rect } with x ≥ 0, y ≥ 0, w ≥ 8, h ≥ 8, all multiples of 8. Required for action "move".',
            items: {
              type: 'object',
              properties: {
                widgetId: { type: 'string' },
                rect: MOVE_ITEM_RECT_SCHEMA,
              },
              required: ['widgetId', 'rect'],
              additionalProperties: false,
            },
          },
          source: SOURCE_SCHEMA,
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute: async (raw) => {
        const input = parseWidgetToolInput(raw);
        const scope = deps.resolveScope();
        switch (input.action) {
          case 'create': {
            const dashboardId = requireDashboardId(input.action, input);
            const { rect, doc } = createInputOf(input);
            assertValidWidgetDoc('create', doc);
            return await deps.dashboards.createWidget(scope.orgId, dashboardId, {
              rect,
              doc: doc as never,
              draft: true,
            });
          }
          case 'update': {
            const dashboardId = requireDashboardId(input.action, input);
            const widgetId = requireWidgetId('update', input);
            if (input.doc !== undefined) {
              assertValidWidgetDoc('update', input.doc);
            }
            await deps.dashboards.updateWidget(scope.orgId, dashboardId, widgetId, {
              ...(input.rect !== undefined ? { rect: input.rect } : {}),
              ...(input.doc !== undefined ? { doc: input.doc as never } : {}),
            });
            return { ok: true, widgetId };
          }
          case 'delete': {
            const dashboardId = requireDashboardId(input.action, input);
            const widgetId = requireWidgetId('delete', input);
            await deps.dashboards.deleteWidget(scope.orgId, dashboardId, widgetId);
            return { ok: true, widgetId };
          }
          case 'move': {
            const dashboardId = requireDashboardId(input.action, input);
            const items = moveItemsOf(input);
            await deps.dashboards.updateLayout(scope.orgId, dashboardId, { items });
            return { ok: true, moved: items.length };
          }
          case 'test': {
            return await deps.dashboards.testSource(scope.orgId, sourceOf(input));
          }
          case 'validate': {
            return validateWidgetDoc(scope.orgId, validateDocOf(input));
          }
        }
      },
    }),
  ];
}
