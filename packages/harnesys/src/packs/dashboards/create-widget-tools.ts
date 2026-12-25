import type { WidgetRect } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import type { DashboardsPackPort } from './port.ts';
import { DOC_SCHEMA, RECT_SCHEMA, SOURCE_SCHEMA } from './schemas.ts';
import { validateWidgetDoc } from './validate-doc.ts';

export interface WidgetToolsDeps {
  dashboards: DashboardsPackPort;
  resolveScope: () => CapabilityScope;
}

interface DashboardIdInput {
  dashboardId: string;
}

interface WidgetIdInput extends DashboardIdInput {
  widgetId: string;
}

const WIDGET_ACTIONS = ['create', 'update'] as const;
type WidgetAction = (typeof WIDGET_ACTIONS)[number];

interface WidgetToolInput extends DashboardIdInput {
  action: WidgetAction;
  widgetId?: string;
  rect?: WidgetRect;
  doc?: Record<string, unknown>;
}

interface LayoutMoveInput extends DashboardIdInput {
  items: { widgetId: string; rect: WidgetRect }[];
}

interface WidgetValidateInput {
  doc: Record<string, unknown>;
}

function parseWidgetToolInput(raw: unknown): WidgetToolInput {
  const input = (raw ?? {}) as Partial<WidgetToolInput> & { action?: unknown };
  const action = input.action;
  if (typeof action !== 'string' || !(WIDGET_ACTIONS as readonly string[]).includes(action)) {
    throw new Error(
      `unknown dashboard_widget action: ${JSON.stringify(action)}; valid actions: ${WIDGET_ACTIONS.join(', ')}`,
    );
  }
  return { ...input, action: action as WidgetAction, dashboardId: input.dashboardId as string };
}

function createInputOf(input: WidgetToolInput): {
  rect: WidgetRect;
  doc: Record<string, unknown>;
} {
  const missing = (['rect', 'doc'] as const).filter((key) => input[key] === undefined);
  if (missing.length > 0) {
    throw new Error(
      `dashboard_widget action "create" requires ${missing.join(' and ')} (missing: ${missing.join(', ')}); pass dashboardId, rect and doc, or validate the doc first with dashboard_widgets_validate`,
    );
  }
  if (input.widgetId !== undefined) {
    throw new Error(
      'dashboard_widget action "create" does not accept widgetId; omit it, or use action "update" with widgetId to edit an existing widget',
    );
  }
  return { rect: input.rect as WidgetRect, doc: input.doc as Record<string, unknown> };
}

export function createWidgetTools(deps: WidgetToolsDeps): ToolDefinition[] {
  return [
    tool('dashboard_widget', {
      group: 'dashboards',
      description:
        'Create or update a widget on a dashboard. action "create" takes { action, dashboardId, rect, doc } and creates the widget as DRAFT (status draft) for human approval in the dashboard UI. action "update" takes { action, dashboardId, widgetId, rect?, doc? } and changes its rect and/or doc (title, items, sources, transform, state, derived); a doc change to an agent-created widget sends it back to draft for human approval, while rect-only edits and human-authored widgets keep their current status. ' +
        'Load the widget-creator skill (load_skill widget-creator) before composing one, and run dashboard_widgets_validate on the doc first. ' +
        'Sources: orgApi with a path starting /orgs/<orgId>, or external with url/headers/secretRefs where header values reference vault entries as {{vault:name}} — never inline secrets; optional transform JS. Item `props` hold static data, `bindings` carry data in, `on` carries events out. The canvas is a free pixel grid with an 8 px step. ' +
        'IMPORTANT: created widgets land as DRAFT (status draft) and need human approval in the dashboard UI before activation; tell the user to review and approve. Validate external sources first with dashboard_widgets_test.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...WIDGET_ACTIONS],
            description:
              'create adds a new widget (requires dashboardId, rect and doc); update edits an existing widget (requires dashboardId and widgetId, plus rect and/or doc).',
          },
          dashboardId: { type: 'string' },
          widgetId: {
            type: 'string',
            description:
              'Existing widget id from dashboard action "get"; required for action "update".',
          },
          rect: RECT_SCHEMA,
          doc: DOC_SCHEMA,
        },
        required: ['action', 'dashboardId'],
        additionalProperties: false,
      },
      sideEffect: 'write',
      execute: async (raw) => {
        const scope = deps.resolveScope();
        const input = parseWidgetToolInput(raw);
        if (input.action === 'create') {
          const { rect, doc } = createInputOf(input);
          return await deps.dashboards.createWidget(scope.orgId, input.dashboardId, {
            rect,
            doc: doc as never,
            draft: true,
          });
        }
        if (input.widgetId === undefined) {
          throw new Error(
            'dashboard_widget action "update" requires widgetId; read widget ids with dashboard action "get", or use action "create" to add a new widget',
          );
        }
        await deps.dashboards.updateWidget(scope.orgId, input.dashboardId, input.widgetId, {
          ...(input.rect !== undefined ? { rect: input.rect } : {}),
          ...(input.doc !== undefined ? { doc: input.doc as never } : {}),
        });
        return { ok: true, widgetId: input.widgetId };
      },
    }),
    tool('dashboard_widgets_delete', {
      group: 'dashboards',
      description:
        'Delete a widget from a dashboard; use dashboard_widget action "update" to edit it instead of removing it. Returns { ok, widgetId }.',
      input: {
        type: 'object',
        properties: {
          dashboardId: { type: 'string' },
          widgetId: { type: 'string' },
        },
        required: ['dashboardId', 'widgetId'],
        additionalProperties: false,
      },
      sideEffect: 'write',
      execute: async (raw) => {
        const scope = deps.resolveScope();
        const input = raw as WidgetIdInput;
        await deps.dashboards.deleteWidget(scope.orgId, input.dashboardId, input.widgetId);
        return { ok: true, widgetId: input.widgetId };
      },
    }),
    tool('dashboard_widgets_move', {
      group: 'dashboards',
      description:
        'Batch-move widgets on the pixel grid: items is a list of { widgetId, rect } with x ≥ 0, y ≥ 0, w ≥ 8, h ≥ 8, all multiples of 8. Applies all rects in one call.',
      input: {
        type: 'object',
        properties: {
          dashboardId: { type: 'string' },
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: {
              type: 'object',
              properties: {
                widgetId: { type: 'string' },
                rect: RECT_SCHEMA,
              },
              required: ['widgetId', 'rect'],
              additionalProperties: false,
            },
          },
        },
        required: ['dashboardId', 'items'],
        additionalProperties: false,
      },
      sideEffect: 'write',
      execute: async (raw) => {
        const scope = deps.resolveScope();
        const input = raw as LayoutMoveInput;
        await deps.dashboards.updateLayout(scope.orgId, input.dashboardId, { items: input.items });
        return { ok: true, moved: input.items.length };
      },
    }),
    tool('dashboard_widgets_test', {
      group: 'dashboards',
      description:
        'Dry-run a widget source definition without persisting it. External sources: validates the url, headers and vault secret resolution and returns the fetched payload. orgApi sources: the server cannot fetch them (the dashboard client runs them with the viewer session), so this statically checks the path against the org guard and the served catalog — ok:true returns { validated, catalogId }; compare paths with dashboard_catalog_get. On an orgApi source `method` may be omitted: the test applies the contract default GET, exactly like create. Use before embedding the source into a widget doc.',
      input: {
        type: 'object',
        properties: {
          source: SOURCE_SCHEMA,
        },
        required: ['source'],
        additionalProperties: false,
      },
      sideEffect: 'read',
      execute: async (raw) => {
        const scope = deps.resolveScope();
        const { source } = raw as { source: unknown };
        return await deps.dashboards.testSource(scope.orgId, source);
      },
    }),
    tool('dashboard_widgets_validate', {
      group: 'dashboards',
      description:
        'Dry-run a WidgetDoc without writing anything and get structured issues: { ok, issues: [{ path, message }] } with dot paths inside the doc. It runs the exact check create and update run - contract schema, props against the primitive descriptor, event names, binding roots, derived cycles, source param placement and callApi/source orgs - so a doc that passes here is accepted by the write path.',
      input: {
        type: 'object',
        properties: {
          doc: {
            type: 'object',
            description:
              'Candidate WidgetDoc, any shape. It is not pre-validated against the full contract schema: the tool runs the check itself and every violation comes back as a flat { path, message } issue.',
          },
        },
        required: ['doc'],
        additionalProperties: false,
      },
      sideEffect: 'pure',
      execute: (raw) => {
        const scope = deps.resolveScope();
        const { doc } = raw as WidgetValidateInput;
        return validateWidgetDoc(scope.orgId, doc);
      },
    }),
  ];
}
