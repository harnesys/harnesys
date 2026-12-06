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
  WORKSPACE_SCHEMA,
} from './schemas.ts';
import { createScriptTools } from './script-tools.ts';
import { createSubscriptionTools } from './subscription-tools.ts';

export type { AutomationToolsDeps } from './schemas.ts';

interface EnabledInput {
  instanceId: string;
  enabled: boolean;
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
        'List trigger kinds provided by installed add-ons (addonId, kind, title, configFields, connection, limits, actions) plus the org context (timezone for cron kinds). Use it before automation_create to learn the config fields a kind expects and the actions it publishes. Pass addonId to narrow the list.',
      input: {
        type: 'object',
        properties: { addonId: { type: 'string', minLength: 1 } },
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const addonId = (raw as { addonId?: string }).addonId;
          const scope = deps.resolveScope();
          const items = await deps.automations.listKinds(scope.orgId);
          const org = await deps.automations.orgContext(scope.orgId);
          return {
            items: addonId === undefined ? items : items.filter((k) => k.addonId === addonId),
            org,
          };
        }),
    }),
    tool('automation_list', {
      group: 'automations',
      description:
        'List trigger instances in the organization: instanceId, addonId, kind, label, enabled, instructions, config and target (thread, agent, workspace, scripts). Each item carries delivery: where a fire goes; delivery.warning marks a target that is not this thread and this agent, or a wake thread that was deleted (the automation fires nothing).',
      input: { type: 'object' },
      execute: () =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const items = await deps.automations.list(scope.orgId);
          return { items: items.map((item) => ({ ...item, delivery: deliveryOf(item, scope) })) };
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
          return {
            instance,
            delivery: deliveryOf(instance, scope),
            readback: readbackOf(instance),
          };
        }),
    }),
    ...createAutomationCreateTools(deps),
    tool('automation_update', {
      group: 'automations',
      description:
        'Update a trigger instance: label, config, instructions, enabled, or target fields (threadId/agentId/modeId/workspace/scripts). Without targetKind the target fields merge into the stored target (scripts alone changes only scripts); scripts: {} clears pre/post scripts. With targetKind (current | new | existing | notify) the target is replaced wholesale: "new" creates a dedicated chat thread for agentId (defaults to you), exactly like automation_create; "notify" needs channel+recipient and removes the agent run. ' +
        TARGET_AGENT_RULE,
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1 },
          config: { type: 'object' },
          instructions: { type: 'string' },
          enabled: { type: 'boolean' },
          targetKind: {
            type: 'string',
            enum: [...AUTOMATION_UPDATE_TARGET_KINDS],
            description:
              'Replace the whole target instead of patching fields: current = this chat and you; new = a dedicated chat thread created for agentId (defaults to you); existing = the threadId you pass, agentId (defaults to you) must already be a member; notify = channel+recipient, no agent run',
          },
          threadId: {
            type: 'string',
            description:
              'Target thread: required with targetKind "existing", rejected with current/new/notify; without targetKind it moves the stored target to this thread',
          },
          agentId: {
            type: 'string',
            description:
              'Agent that runs fires; with targetKind "new" its dedicated thread is created; with "existing" it must already be a member of threadId',
          },
          modeId: {
            type: 'string',
            description: 'Optional agent mode preset id (modes_list)',
          },
          workspace: WORKSPACE_SCHEMA,
          scripts: SCRIPTS_SCHEMA,
          ...NOTIFY_FIELD_SCHEMAS,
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
            updateRequestOf(input, scope),
          );
          return {
            instance,
            delivery: deliveryOf(instance, scope),
            readback: readbackOf(instance),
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
    tool('automation_delete', {
      group: 'automations',
      description:
        'Delete a trigger instance permanently. Requires confirm=true. Prefer automation_set_enabled for a reversible pause.',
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
