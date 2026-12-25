import {
  InstantiateWorkflowTemplateBodySchema,
  type ListWorkflowTemplatesQuery,
  type WorkflowTemplate,
} from '@harnesys/contracts';
import { z } from 'zod';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import type { WorkflowToolsDeps } from './definition-tools.ts';
import { runWorkflowGuard } from './errors.ts';
import {
  ListWorkflowTemplatesToolInputSchema,
  TEMPLATE_LIST_SORTS,
  WORKFLOW_TEMPLATE_ACTIONS,
  WORKFLOW_TEMPLATE_INPUT,
  type WorkflowTemplateAction,
} from './schemas.ts';
import { invalidWorkflowInput, validationFailedResult } from './tool-input.ts';
import { validateWorkflowSpecWithActions } from './validation.ts';

type TemplateListSort = (typeof TEMPLATE_LIST_SORTS)[number];

function hasTemplateAction(value: unknown): value is WorkflowTemplateAction {
  return (
    typeof value === 'string' && (WORKFLOW_TEMPLATE_ACTIONS as readonly unknown[]).includes(value)
  );
}

function actionOf(raw: unknown): unknown {
  return raw !== null && typeof raw === 'object' ? (raw as { action?: unknown }).action : undefined;
}

function templateSideEffectForInput(input: unknown): SideEffect {
  return actionOf(input) === 'list' ? 'read' : 'write';
}

function invalidTemplateActionResult(action: unknown) {
  const shown = JSON.stringify(action) ?? String(action);
  return invalidWorkflowInput('workflow_template', [
    {
      path: ['action'],
      message: `unknown action: ${shown}; valid actions: ${WORKFLOW_TEMPLATE_ACTIONS.join(', ')}. Use action "list" to list templates, or "instantiate" with templateId to create a draft definition.`,
      code: 'invalid_value',
    },
  ]);
}

function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareTimestamps(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) {
    return compareStrings(a, b);
  }
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
    return ta < tb ? -1 : 1;
  }
  return compareStrings(a, b);
}

function sortTemplates(
  items: readonly WorkflowTemplate[],
  sort: TemplateListSort,
): WorkflowTemplate[] {
  return [...items].sort((a, b) => {
    let primary = 0;
    switch (sort) {
      case 'name_asc':
        primary =
          compareStrings(a.name.toLowerCase(), b.name.toLowerCase()) ||
          compareStrings(a.name, b.name);
        break;
      case 'name_desc':
        primary =
          compareStrings(b.name.toLowerCase(), a.name.toLowerCase()) ||
          compareStrings(b.name, a.name);
        break;
      case 'updated_asc':
        primary = compareTimestamps(
          a.updatedAt ?? a.createdAt ?? '',
          b.updatedAt ?? b.createdAt ?? '',
        );
        break;
      case 'updated_desc':
        primary = compareTimestamps(
          b.updatedAt ?? b.createdAt ?? '',
          a.updatedAt ?? a.createdAt ?? '',
        );
        break;
    }
    return primary !== 0 ? primary : compareStrings(a.id, b.id);
  });
}

function toTemplateQuery(
  input: z.infer<typeof ListWorkflowTemplatesToolInputSchema>,
): ListWorkflowTemplatesQuery {
  const query: ListWorkflowTemplatesQuery = {};
  if (input.query !== undefined) {
    query.query = input.query;
  }
  if (input.tag !== undefined) {
    query.tag = input.tag;
  }
  return query;
}

async function executeTemplatesList(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const parsed = ListWorkflowTemplatesToolInputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_template', parsed.error.issues);
  }
  const input = parsed.data;
  const response = await deps.port.listTemplates(deps.resolveScope(), toTemplateQuery(input));
  const sorted = sortTemplates(response.items, input.sort);
  const total = sorted.length;
  const page = sorted.slice(input.offset, input.offset + input.limit);
  const items = input.detail ? page : page.map(templateSummary);
  const hasMore = input.offset + input.limit < total;
  return {
    items,
    count: items.length,
    total,
    offset: input.offset,
    limit: input.limit,
    ...(hasMore ? { nextOffset: input.offset + input.limit } : {}),
  };
}

async function executeTemplateInstantiate(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const scope = deps.resolveScope();
  const input = (raw ?? {}) as { templateId?: unknown } & Record<string, unknown>;
  const templateId = input.templateId;
  if (typeof templateId !== 'string' || templateId.trim().length === 0) {
    return invalidWorkflowInput('workflow_template', [
      {
        path: ['templateId'],
        message: 'templateId must be a non-empty string from workflow_template action "list"',
        code: 'invalid_type',
      },
    ]);
  }
  const body = { ...input };
  delete body.templateId;
  delete body.action;
  if (body.specOverride !== undefined) {
    const validation = validateWorkflowSpecWithActions(body.specOverride);
    if (!validation.valid) {
      return validationFailedResult(
        'specOverride has errors; fix them before instantiating the template',
        validation.issues,
        ['specOverride'],
      );
    }
  }
  const parsed = InstantiateWorkflowTemplateBodySchema.safeParse(body);
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_template', parsed.error.issues);
  }
  return await deps.port.instantiateTemplate(scope, templateId, parsed.data);
}

async function executeWorkflowTemplate(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const action = actionOf(raw);
  if (!hasTemplateAction(action)) {
    return invalidTemplateActionResult(action);
  }
  if (action === 'list') {
    return await executeTemplatesList(deps, raw);
  }
  return await executeTemplateInstantiate(deps, raw);
}

function templateSummary(template: WorkflowTemplate) {
  return {
    id: template.id,
    source: template.source,
    name: template.name,
    description: template.description,
    tags: template.tags,
    ...(template.createdBy !== undefined ? { createdBy: template.createdBy } : {}),
    ...(template.createdAt !== undefined ? { createdAt: template.createdAt } : {}),
    ...(template.updatedAt !== undefined ? { updatedAt: template.updatedAt } : {}),
  };
}

export function createWorkflowTemplateTools(deps: WorkflowToolsDeps): ToolDefinition[] {
  return [
    tool('workflow_template', {
      group: 'workflows',
      description:
        'Manage workflow templates by action. action "list": list workflow templates available to this organization: bundled starter templates plus org templates. Filters: query (name/description substring) and tag. Sort: name_asc (default), name_desc, updated_desc, updated_asc (ties broken by id). Pagination: limit 1..200 (default 50), offset (default 0). Returns { items, count, total, offset, limit, nextOffset? } where total is the number of filtered templates before pagination and nextOffset is present only when more rows remain. By default items are compact summaries { id, source (bundled|org), name, description, tags, createdBy?, createdAt?, updatedAt? } without spec. Pass detail:true for full WorkflowTemplate rows including spec (WorkflowSpec); action "instantiate" only needs the templateId, so detail is unnecessary unless you want to inspect the spec ahead of time. Bundled starter ids: bundled:audit-and-verify, bundled:fix-until-check, bundled:parallel-files-worktree, bundled:review-changes, bundled:research-cross-check, bundled:flaky-test-hunt, bundled:deep-research, bundled:human-approval-gate, bundled:pipeline-script-gate, bundled:decision-triage-gate, bundled:confidence-human-escalation. Template specs use placeholder agentIds (11111111-1111-4111-8111-1111111111xx): map them to real agents from agents_list with specOverride before running. action "instantiate": create a new draft workflow definition from a template without modifying the template. Input { action: "instantiate", templateId (from action "list"), name?, slug?, description?, tags?, specOverride? }. Omitted name/slug/description/tags come from the template; specOverride replaces the template spec (validated first; use it to swap placeholder agentIds for real agents from agents_list, e.g. template bundled:audit-and-verify uses 11111111-1111-4111-8111-111111111101 for discover/report, ...102 for verify). The new definition is a draft: validate it with workflow_def action "validate" and publish with workflow_def action "publish" before workflow_run. Returns { definition }. Errors: workflow_template_not_found (call workflow_template action "list" for exact ids), workflow_validation_failed with issues[] (path/nodeId/action), workflow_slug_taken, workflow_input_invalid (including unknown action; valid actions: list, instantiate).',
      input: WORKFLOW_TEMPLATE_INPUT,
      sideEffect: 'write',
      sideEffectFor: templateSideEffectForInput,
      execute: (raw) => runWorkflowGuard(async () => await executeWorkflowTemplate(deps, raw)),
    }),
  ];
}
