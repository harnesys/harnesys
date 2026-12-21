import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';
import { createAutomationActionTool } from './action-tool.ts';
import {
  AUTOMATION_UPDATE_TARGET_KINDS,
  type AutomationUpdateToolInput,
  updateRequestOf,
} from './automation-target.ts';
import { createAutomationCreateTools } from './create-tools.ts';
import { deliveryOf, readbackOf } from './delivery.ts';
import {
  type AutomationToolsDeps,
  NOTIFY_FIELD_SCHEMAS,
  SCRIPTS_SCHEMA,
  TARGET_AGENT_RULE,
  WORKFLOW_FIELD_SCHEMAS,
  WORKSPACE_SCHEMA,
} from './schemas.ts';
import { createScriptTools } from './script-tools.ts';
import { createSubscriptionTools } from './subscription-tools.ts';
import { withWorkspaceView } from './workspace.ts';

export type { AutomationToolsDeps } from './schemas.ts';

interface EnabledInput {
  instanceId: string;
  enabled: boolean;
}

interface ListInput {
  archived?: boolean;
  addonId?: string;
  compact?: boolean;
  limit?: number;
  offset?: number;
}
const LIST_DEFAULT_LIMIT = 50;
const LIST_MAX_LIMIT = 200;
const LIMIT_INPUT = {
  type: 'integer',
  minimum: 1,
  maximum: LIST_MAX_LIMIT,
  description: `Max items per page, 1..${LIST_MAX_LIMIT}. Default ${LIST_DEFAULT_LIMIT}.`,
};
const OFFSET_INPUT = {
  type: 'integer',
  minimum: 0,
  description: 'Number of items to skip before the page. Default 0.',
};

function pageOf<T>(items: T[], offset: number, limit: number) {
  const page = items.slice(offset, offset + limit);
  const nextOffset = offset + page.length < items.length ? offset + page.length : undefined;
  return { items: page, count: page.length, total: items.length, nextOffset };
}

interface ArchiveInput {
  instanceId: string;
}

interface DeleteInput {
  instanceId: string;
  confirm?: boolean;
}
export function createAutomationTools(deps: AutomationToolsDeps): ToolDefinition[] {
  return [
    tool('automation_kind_list', {
      group: 'automations',
      description:
        'List trigger kinds provided by installed add-ons (addonId, addonTitle, kind, title, description?, configFields?, connection?, standard?, limits?, actions?) plus the org context (timezone for cron kinds). Use it before automation_create to learn the config fields a kind expects and the actions it publishes. Pass addonId to narrow the list. compact: true returns only { addonId, addonTitle, kind, title, description? } (omits configFields, connection, standard, limits and actions) for lightweight discovery; keep compact false (default) when you need configFields for automation_create. Paginated with limit 1..200 (default 50), offset (default 0); response includes { items, org, count, total, offset, limit, nextOffset? } where count is the returned page size and total is the matching kind count.',
      input: {
        type: 'object',
        properties: {
          addonId: { type: 'string', minLength: 1 },
          compact: { type: 'boolean', description: 'Omit heavy fields. Default false.' },
          limit: LIMIT_INPUT,
          offset: OFFSET_INPUT,
        },
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = (raw ?? {}) as ListInput;
          const scope = deps.resolveScope();
          const allItems = await deps.automations.listKinds(scope.orgId);
          const org = await deps.automations.orgContext(scope.orgId);
          const filtered =
            input.addonId === undefined
              ? allItems
              : allItems.filter((k) => k.addonId === input.addonId);
          const offset = input.offset ?? 0;
          const limit = input.limit ?? LIST_DEFAULT_LIMIT;
          const page = pageOf(filtered, offset, limit);
          const items =
            input.compact === true
              ? page.items.map(({ addonId, addonTitle, kind, title, description }) => ({
                  addonId,
                  addonTitle,
                  kind,
                  title,
                  ...(description === undefined ? {} : { description }),
                }))
              : page.items;
          return {
            items,
            org,
            count: page.count,
            total: page.total,
            offset,
            limit,
            ...(page.nextOffset === undefined ? {} : { nextOffset: page.nextOffset }),
          };
        }),
    }),
    tool('automation_list', {
      group: 'automations',
      description:
        'List trigger instances in the organization: instanceId, addonId, kind, label, enabled, once, archivedAt, instructions, config and target (thread, agent, workspace, scripts, workflowId, workflowVersion, args). Live instances by default; archived=true lists the archive instead. Each item carries delivery: where a fire goes (thread, script, notify or workflow); delivery.warning marks a target that is not this thread and this agent, or a wake thread that was deleted (the automation fires nothing). compact: true returns only { instanceId, addonId, kind, label, enabled, once, archivedAt, targetKind?, delivery } and omits instructions, config, target, actions, channel and timestamps. Paginated with limit 1..200 (default 50), offset (default 0); response is { items, count, total, offset, limit, nextOffset? } where count is the returned page size and total is all matching instances.',
      input: {
        type: 'object',
        properties: {
          archived: { type: 'boolean', description: 'List archived instead of live ones' },
          compact: { type: 'boolean', description: 'Omit heavy fields. Default false.' },
          limit: LIMIT_INPUT,
          offset: OFFSET_INPUT,
        },
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = (raw ?? {}) as ListInput;
          const scope = deps.resolveScope();
          const allItems = await deps.automations.list(scope.orgId, {
            ...(input.archived === undefined ? {} : { archived: input.archived === true }),
          });
          const offset = input.offset ?? 0;
          const limit = input.limit ?? LIST_DEFAULT_LIMIT;
          const page = pageOf(allItems, offset, limit);
          let items: Array<Record<string, unknown>>;
          if (input.compact === true) {
            items = page.items.map((item) => ({
              instanceId: item.instanceId,
              addonId: item.addonId,
              kind: item.kind,
              label: item.label,
              enabled: item.enabled,
              once: item.once,
              archivedAt: item.archivedAt,
              ...(item.targetKind === undefined ? {} : { targetKind: item.targetKind }),
              delivery: deliveryOf(item, scope),
            }));
          } else {
            const mapped = await Promise.all(
              page.items.map((item) => withWorkspaceView(deps, scope, item)),
            );
            items = mapped.map((item) => ({ ...item, delivery: deliveryOf(item, scope) }));
          }
          return {
            items,
            count: page.count,
            total: page.total,
            offset,
            limit,
            ...(page.nextOffset === undefined ? {} : { nextOffset: page.nextOffset }),
          };
        }),
    }),
    tool('automation_get', {
      group: 'automations',
      description:
        'Read one trigger instance with its full target, including pre/post scripts and their gate, plus the actions its kind publishes. delivery states where fires go; delivery.warning marks a foreign destination (this conversation sees nothing) or a wake thread that was deleted (the automation fires nothing until retargeted). readback names the automation_fires and threads_tail calls that verify a fire.',
      input: {
        type: 'object',
        properties: { instanceId: { type: 'string', minLength: 1 } },
        required: ['instanceId'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const instance = await deps.automations.get(
            scope.orgId,
            (raw as { instanceId: string }).instanceId,
          );
          if (!instance) {
            return { error: 'trigger instance not found' };
          }
          const mapped = await withWorkspaceView(deps, scope, instance);
          return {
            instance: mapped,
            delivery: deliveryOf(mapped, scope),
            readback: readbackOf(mapped),
          };
        }),
    }),
    ...createAutomationCreateTools(deps),
    tool('automation_update', {
      group: 'automations',
      description:
        'Update a trigger instance: label, config, instructions, enabled, once, or target fields (threadId/agentId/modeId/workspace/scripts/workflowId/workflowVersion/args). Without targetKind the target fields merge into the stored target (scripts alone changes only scripts); scripts: {} clears pre/post scripts. With targetKind (current | new | existing | script | notify | workflow) the target is replaced wholesale: "new" creates a dedicated chat thread for agentId (defaults to you); "script" runs scripts only with workspace and scripts; "notify" needs channel+recipient and removes the agent run; "workflow" starts a workflow run with workflowId, optional workflowVersion and args (removes agent, thread, scripts and notify fields). ' +
        TARGET_AGENT_RULE,
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1 },
          config: { type: 'object' },
          instructions: { type: 'string' },
          enabled: { type: 'boolean' },
          once: {
            type: 'boolean',
            description:
              'One-shot: after the next accepted fire the instance archives itself; set false to keep it recurring',
          },
          targetKind: {
            type: 'string',
            enum: [...AUTOMATION_UPDATE_TARGET_KINDS],
            description:
              'Replace the whole target instead of patching fields: current = this chat and you; new = a dedicated chat thread created for agentId (defaults to you); existing = the threadId you pass, agentId (defaults to you) must already be a member; script = scripts only with workspace and scripts, no agent or thread; notify = channel+recipient, no agent run; workflow = start a workflow run with workflowId, optional workflowVersion and args, no agent or thread',
          },
          threadId: {
            type: 'string',
            description:
              'Target thread: required with targetKind "existing", rejected with current/new/script/notify/workflow; without targetKind it moves the stored target to this thread',
          },
          agentId: {
            type: 'string',
            description:
              'Agent that runs fires, by agent id from agents_list (not the actorId issue/board tools take); with targetKind "new" its dedicated thread is created; with "existing" it must already be a member of threadId',
          },
          modeId: {
            type: 'string',
            description: 'Optional agent mode preset id (modes_list)',
          },
          workspace: WORKSPACE_SCHEMA,
          scripts: SCRIPTS_SCHEMA,
          ...NOTIFY_FIELD_SCHEMAS,
          ...WORKFLOW_FIELD_SCHEMAS,
        },
        required: ['instanceId'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as AutomationUpdateToolInput;
          const scope = deps.resolveScope();
          const instance = await deps.automations.update(
            scope.orgId,
            await updateRequestOf(deps, input, scope),
          );
          const mapped = await withWorkspaceView(deps, scope, instance);
          return {
            instance: mapped,
            delivery: deliveryOf(mapped, scope),
            readback: readbackOf(mapped),
          };
        }),
    }),
    createAutomationActionTool(deps),
    tool('automation_set_enabled', {
      group: 'automations',
      description:
        'Pause or resume a trigger instance. A paused instance keeps its config, target and scripts and fires nothing until resumed.',
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          enabled: { type: 'boolean' },
        },
        required: ['instanceId', 'enabled'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as EnabledInput;
          await deps.automations.setEnabled(
            deps.resolveScope().orgId,
            input.instanceId,
            input.enabled,
          );
          return { ok: true, instanceId: input.instanceId, enabled: input.enabled };
        }),
    }),
    tool('automation_archive', {
      group: 'automations',
      description:
        'Archive a trigger instance instead of deleting it: it stops firing, disappears from the live list and keeps its config, target, scripts and fire journal. Reversible with automation_unarchive; delete later with automation_delete (manually or from a scheduled automation). One-shot instances archive themselves after the first accepted fire.',
      input: {
        type: 'object',
        properties: { instanceId: { type: 'string', minLength: 1 } },
        required: ['instanceId'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as ArchiveInput;
          await deps.automations.archive(deps.resolveScope().orgId, input.instanceId);
          return { ok: true, instanceId: input.instanceId, archived: true };
        }),
    }),
    tool('automation_unarchive', {
      group: 'automations',
      description:
        'Restore an archived trigger instance. It returns to the enabled/paused state it had before archiving; a one-shot instance stays one-shot (set once=false with automation_update to make it recurring).',
      input: {
        type: 'object',
        properties: { instanceId: { type: 'string', minLength: 1 } },
        required: ['instanceId'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as ArchiveInput;
          const scope = deps.resolveScope();
          await deps.automations.restore(scope.orgId, input.instanceId);
          const instance = await deps.automations.get(scope.orgId, input.instanceId);
          return {
            ok: true,
            instance: instance === null ? null : await withWorkspaceView(deps, scope, instance),
            archived: false,
          };
        }),
    }),
    tool('automation_delete', {
      group: 'automations',
      description:
        'Delete a trigger instance permanently. Requires confirm=true. Archive first with automation_archive when you want an auditable, reversible stop; deletion also works on archived instances.',
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          confirm: { type: 'boolean' },
        },
        required: ['instanceId'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as DeleteInput;
          if (!input.confirm) {
            return { error: 'confirm=true is required to delete a trigger instance' };
          }
          await deps.automations.remove(deps.resolveScope().orgId, input.instanceId);
          return { ok: true, instanceId: input.instanceId, deleted: true };
        }),
    }),
    ...createSubscriptionTools(deps),
    ...createScriptTools(deps),
  ];
}
