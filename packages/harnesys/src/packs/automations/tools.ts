import type { JsonSchema } from '../../domain/json-schema.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationAdminPort } from '../../ports/automation-admin.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';
import { createAutomationActionTool } from './action-tool.ts';
import {
  type AutomationCreateToolInput,
  createPayloadOf,
  type TargetFields,
  targetPatchOf,
} from './automation-target.ts';
import { deliveryOf } from './delivery.ts';
import { GATE_ARMS_SHAPE } from './gate-shape.ts';
import { createScriptTools } from './script-tools.ts';
import { createSubscriptionTools } from './subscription-tools.ts';

export interface AutomationToolsDeps {
  automations: AutomationAdminPort;
  resolveScope: () => CapabilityScope;
}

const TARGET_AGENT_RULE =
  'The target agent must already be a member of the target thread: personal threads (chat, issue) hold exactly one agent, so a trigger there can only run that agent. To run another agent, target a thread it owns (the WebUI automation form creates one with "New dedicated thread") or a group thread that includes it. Only the target agent is woken: whenever the target is another thread or another agent, the result\'s delivery.warning names the destination and reminds you that this conversation sees nothing — read automation_fires or threads_tail on that thread before concluding a fire was lost. A foreign target is for work that really belongs there (delegation, a shared group thread); say why in the label or instructions instead of targeting another thread by accident. delivery.warning also marks a deleted wake thread: such an instance fires nothing until you retarget it to an existing thread.';

const SCRIPTS_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Pre/post scripts with an optional gate (pre, post, agent?: always|conditional|never, escalate). script = { command, args?, shell?: bash|zsh|sh|powershell, timeoutS?: 1..600 (default 30), env? }. Gate (pre.gate, escalate.gate) is one arm: ' +
    GATE_ARMS_SHAPE +
    '. pre runs before the fire limits and can suppress the run (exit 2, unmatched gate, or failed command under skip-run). post runs after a terminal run status. agent=never: pre is the whole job, no agent run (post still runs on the script result); agent=conditional: agent run only when escalate matches (onFailure on a failed/timed-out script, or gate passed on the output). acknowledged is set to true automatically.',
  properties: {
    acknowledged: { type: 'boolean' },
    pre: {
      type: 'object',
      description:
        '{ script, gate?, onError?: skip-run|run-with-note|ignore, injectStdout?, onWorkspaceMissing?: skip-run|fail }',
    },
    post: { type: 'object', description: '{ script, when?: always|success|failure }' },
    agent: {
      type: 'string',
      enum: ['always', 'conditional', 'never'],
      description: 'always | conditional (needs escalate) | never (pre is the job)',
    },
    escalate: {
      type: 'object',
      description:
        '{ onFailure?: boolean (default true), gate? } — agent=conditional needs ≥1 live rule; gate uses the pre gate arms',
    },
  },
};

const WORKSPACE_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Workspace binding: { kind: inherit | thread | folder { path } | source { sourceId, subpath? } | worktree { sourceId, worktreeId, subpath? } }. Applies to the target thread.',
};

interface UpdateInput extends TargetFields {
  instanceId: string;
  label?: string;
  config?: Record<string, unknown>;
  instructions?: string;
  enabled?: boolean;
}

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
        'List trigger kinds provided by installed add-ons (addonId, kind, title, configFields, connection, limits, actions). Use it before automation_create to learn the config fields a kind expects and the actions it publishes. Pass addonId to narrow the list.',
      input: {
        type: 'object',
        properties: { addonId: { type: 'string', minLength: 1 } },
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const addonId = (raw as { addonId?: string }).addonId;
          const items = await deps.automations.listKinds(deps.resolveScope().orgId);
          return {
            items: addonId === undefined ? items : items.filter((k) => k.addonId === addonId),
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
        'Read one trigger instance with its full target, including pre/post scripts and their gate, plus the actions its kind publishes. delivery states where fires go; delivery.warning marks a foreign destination (this conversation sees nothing) or a wake thread that was deleted (the automation fires nothing until retargeted).',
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
          return { instance, delivery: deliveryOf(instance, scope) };
        }),
    }),
    tool('automation_create', {
      group: 'automations',
      description:
        'Create a trigger instance: addonId+kind of an installed add-on (config fields: automation_kind_list), or omit both for a platform event subscription (kind "subscription"): config { events, filters? }, events = comma-separated globs over automation_events names, e.g. "platform:issues:*, acme.github:pulls:*", filters = optional JSON string of dot-path matchers: equality "{\\"change\\":\\"status\\"}", a list, or a glob "{\\"changedPath\\":{\\"glob\\":\\"runs/*/manifest.json\\"}}". It fires when a catalog event matches a pattern (and the filters): a thread target wakes the thread with the event payload; a notify target (channel+recipient instead of threadId/agentId) delivers a notification with outcome "notified" and runs no agent — scripts are not allowed there. threadId/agentId default to this thread and agent. ' +
        TARGET_AGENT_RULE +
        ' A thread can hold several instances; all must share one workspace (or all leave it unset), else the host rejects the create with 422. Fires serialize through the thread queue: a fire while the thread is busy is queued and delivered later. workspace and scripts are validated by the host; non-empty scripts are acknowledged automatically.',
      input: {
        type: 'object',
        properties: {
          addonId: {
            type: 'string',
            minLength: 1,
            description:
              'Add-on providing the kind (automation_kind_list); omit together with kind for a platform event subscription',
          },
          kind: {
            type: 'string',
            minLength: 1,
            description: 'Trigger kind of the add-on (automation_kind_list)',
          },
          label: { type: 'string', minLength: 1 },
          config: {
            type: 'object',
            description:
              'Kind config validated against its configFields (automation_kind_list); for a platform subscription { events, filters? } with names from automation_events',
          },
          instructions: { type: 'string' },
          threadId: {
            type: 'string',
            description:
              'Target thread; defaults to this thread. Another thread is allowed: fires land there and this conversation sees nothing — the result delivery.warning names the destination.',
          },
          agentId: {
            type: 'string',
            description:
              'Agent that runs fires; defaults to this agent. Another agent is allowed: only that agent is woken, so this conversation sees nothing — the result delivery.warning names it.',
          },
          modeId: { type: 'string' },
          workspace: WORKSPACE_SCHEMA,
          scripts: SCRIPTS_SCHEMA,
          enabled: { type: 'boolean' },
          channel: {
            type: 'string',
            minLength: 1,
            description:
              'Notify-target channel: inbox (always available), telegram, email, webhook (each needs its add-on connected); mutually exclusive with threadId/agentId',
          },
          recipient: {
            type: 'object',
            description:
              'Validated against the channel configFields: telegram { chatId: "123" }, email { to: "a@b.c" }, webhook { url: "https://…" }. inbox: {} (org notice), {actorId}, {departmentId, targetKind: "department-lead"|"department-members"}, or {targetKind: "org-role", role: "owner"|"admin"}; validated at save and again at fire, an unresolved or departed target fails with the fix named',
          },
        },
        required: ['label'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as AutomationCreateToolInput;
          const scope = deps.resolveScope();
          const instance = await deps.automations.create(
            scope.orgId,
            createPayloadOf(input, scope),
          );
          return { instance, delivery: deliveryOf(instance, scope) };
        }),
    }),
    tool('automation_update', {
      group: 'automations',
      description:
        'Update a trigger instance: label, config, instructions, enabled, or target fields (threadId/agentId/modeId/workspace/scripts). Target fields merge into the stored target (scripts alone changes only scripts); scripts: {} clears pre/post scripts. ' +
        TARGET_AGENT_RULE,
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1 },
          config: { type: 'object' },
          instructions: { type: 'string' },
          enabled: { type: 'boolean' },
          threadId: {
            type: 'string',
            description:
              'New target thread; moving it away from this thread sends every fire there — the result delivery.warning names the destination.',
          },
          agentId: {
            type: 'string',
            description:
              'Agent that runs fires; another agent means only that agent is woken, so this conversation sees nothing — the result delivery.warning names it.',
          },
          modeId: { type: 'string' },
          workspace: WORKSPACE_SCHEMA,
          scripts: SCRIPTS_SCHEMA,
        },
        required: ['instanceId'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as UpdateInput;
          const target = targetPatchOf(input);
          const scope = deps.resolveScope();
          const instance = await deps.automations.update(scope.orgId, {
            instanceId: input.instanceId,
            ...(input.label === undefined ? {} : { label: input.label }),
            ...(input.config === undefined ? {} : { config: input.config }),
            ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
            ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
            ...(target === undefined ? {} : { target }),
          });
          return { instance, delivery: deliveryOf(instance, scope) };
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
