import type { DashboardCatalogEntryDto } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import type { DashboardsPackPort } from './port.ts';
import { materializeTemplate, widgetTemplateById, widgetTemplateSummaries } from './templates.ts';

export interface CatalogToolsDeps {
  dashboards: DashboardsPackPort;
  resolveScope: () => CapabilityScope;
}

export const CATALOG_FIELDS = [
  'id',
  'label',
  'description',
  'method',
  'path',
  'querySchema',
  'responseSchema',
  'invalidatedBy',
] as const;
export type CatalogField = (typeof CATALOG_FIELDS)[number];

interface CatalogGetInput {
  id?: string;
  compact?: boolean;
  limit?: number;
  offset?: number;
  fields?: CatalogField[];
}

interface TemplateGetInput {
  action: 'list' | 'get';
  id?: string;
}

export const TEMPLATE_ACTIONS = ['list', 'get'] as const;
export type TemplateAction = (typeof TEMPLATE_ACTIONS)[number];

function isTemplateAction(value: unknown): value is TemplateAction {
  return typeof value === 'string' && (TEMPLATE_ACTIONS as readonly unknown[]).includes(value);
}

function catalogEntries(
  items: readonly DashboardCatalogEntryDto[],
  id: string | undefined,
): DashboardCatalogEntryDto[] {
  if (id === undefined) {
    return [...items];
  }
  return items.filter((entry) => entry.id === id);
}

function compactEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const { querySchema: _querySchema, responseSchema: _responseSchema, ...rest } = entry;
  return rest;
}

function projectFields(
  entry: Record<string, unknown>,
  fields: readonly CatalogField[],
): Record<string, unknown> {
  return Object.fromEntries(
    fields.filter((field) => field in entry).map((field) => [field, entry[field]]),
  );
}

interface ParsedCatalogQuery {
  id?: string;
  compact: boolean;
  limit: number;
  offset: number;
  fields?: CatalogField[];
}

function parseCatalogQuery(raw: unknown): { value: ParsedCatalogQuery } | { error: string } {
  const input = (raw ?? {}) as CatalogGetInput;
  if (input.fields !== undefined) {
    if (
      !Array.isArray(input.fields) ||
      input.fields.length === 0 ||
      input.fields.some(
        (field) =>
          typeof field !== 'string' || !(CATALOG_FIELDS as readonly string[]).includes(field),
      )
    ) {
      return { error: `fields must be a non-empty array of: ${CATALOG_FIELDS.join(', ')}` };
    }
  }
  const limit = input.limit ?? 100;
  const offset = input.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    return { error: 'limit must be an integer 1..200' };
  }
  if (!Number.isInteger(offset) || offset < 0) {
    return { error: 'offset must be an integer 0 or greater' };
  }
  return {
    value: {
      ...(input.id === undefined ? {} : { id: input.id }),
      compact: input.compact === true,
      limit,
      offset,
      ...(input.fields === undefined ? {} : { fields: [...new Set(input.fields)] }),
    },
  };
}

export function createCatalogTools(deps: CatalogToolsDeps): ToolDefinition[] {
  return [
    tool('dashboard_catalog_get', {
      group: 'dashboards',
      description:
        'Org API catalog for widget sources: every entry with its method, path template (`:orgId` is your org id), query JSON Schema, response JSON Schema and the events/watch topics that invalidate it. Includes sources contributed by installed add-ons; their ids are `<addonId>:<entryId>` and their paths point at that add-on route. Read this before binding a source so response paths in `bindings` match the real payload. Pass `id` for one entry; `compact: true` omits querySchema and responseSchema; `fields[]` selects only those top-level entry fields (id, label, description, method, path, querySchema, responseSchema, invalidatedBy); `compact` is applied before `fields`. Paginated: limit 1..200 (default 100), offset (default 0); returns { items, count, total, offset, limit, nextOffset? } where total is the matching entry count before pagination.',
      input: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Catalog entry id, for example threads, approvals, agents, usage.',
          },
          compact: {
            type: 'boolean',
            description: 'Omit querySchema and responseSchema JSON Schemas (default false)',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 200,
            description: 'Maximum entries to return (1..200, default 100)',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'Number of matching entries to skip (default 0)',
          },
          fields: {
            type: 'array',
            items: { type: 'string', enum: [...CATALOG_FIELDS] },
            minItems: 1,
            uniqueItems: true,
            description: 'Top-level entry fields to project; omit for all fields',
          },
        },
        additionalProperties: false,
      },
      sideEffect: 'pure',
      execute: async (raw) => {
        const parsed = parseCatalogQuery(raw);
        if ('error' in parsed) {
          return parsed;
        }
        const query = parsed.value;
        const catalog = await deps.dashboards.catalog(deps.resolveScope().orgId);
        let entries: Array<Record<string, unknown>> = catalogEntries(catalog.items, query.id).map(
          (entry) => ({ ...entry }),
        );
        if (query.compact) {
          entries = entries.map(compactEntry);
        }
        if (query.fields !== undefined) {
          const fields = query.fields;
          entries = entries.map((entry) => projectFields(entry, fields));
        }
        const total = entries.length;
        const items = entries.slice(query.offset, query.offset + query.limit);
        const nextOffset = query.offset + items.length;
        return {
          items,
          count: items.length,
          total,
          offset: query.offset,
          limit: query.limit,
          ...(nextOffset < total ? { nextOffset } : {}),
        };
      },
    }),
    tool('dashboard_template', {
      group: 'dashboards',
      description:
        'Starter widget templates by action. action "list" returns templates with id, title, description, suggested rect and item/source counts; action "get" (id) returns the full WidgetDoc of one template with `:orgId` already replaced by your org id so it can be passed to dashboard_widget with action "create". Adjust the rect and the doc, then create it; every widget lands as a draft for human approval. Both actions are reads.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...TEMPLATE_ACTIONS],
            description:
              'list = all starter templates (read); get = one template WidgetDoc (read, needs id).',
          },
          id: {
            type: 'string',
            description: 'Template id from dashboard_template action "list". Required for get.',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute: async (raw) => {
        const input = (raw ?? {}) as Partial<TemplateGetInput>;
        const action = input.action;
        if (!isTemplateAction(action)) {
          const valid = TEMPLATE_ACTIONS.join(', ');
          return {
            error: `unknown action: ${JSON.stringify(action)}; valid actions: ${valid}. Use action "list" to list starter templates, or "get" with id to read one template WidgetDoc.`,
          };
        }
        const scope = deps.resolveScope();
        const templates = (await deps.dashboards.widgetTemplates(scope.orgId)).items;
        if (action === 'list') {
          return { items: widgetTemplateSummaries(templates) };
        }
        const id = input.id;
        if (typeof id !== 'string' || id.length === 0) {
          return {
            error:
              'action "get" requires id (from dashboard_template action "list"); call dashboard_template with action "list" to find a template id, then retry.',
          };
        }
        const template = widgetTemplateById(id, templates);
        if (template === undefined) {
          const known = templates.map((entry) => entry.id).join(', ');
          return { error: true, message: `unknown template "${id}"; known: ${known}` };
        }
        return {
          id: template.id,
          title: template.title,
          description: template.description,
          rect: template.rect,
          doc: materializeTemplate(template, scope.orgId),
        };
      },
    }),
  ];
}
