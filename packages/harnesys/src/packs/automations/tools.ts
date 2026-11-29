import type { JsonSchema } from '../../domain/json-schema.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationAdminPort } from '../../ports/automation-admin.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';
import { createAutomationActionTool } from './action-tool.ts';
import { GATE_ARMS_SHAPE } from './gate-shape.ts';
import { createScriptTools } from './script-tools.ts';
import { createSubscriptionTools } from './subscription-tools.ts';

export interface AutomationToolsDeps {
  automations: AutomationAdminPort;
  resolveScope: () => CapabilityScope;
}

const SCRIPTS_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Pre/post scripts with an optional gate. Shape: { pre?: { script, gate?, onError?: skip-run|run-with-note|ignore, injectStdout?, onWorkspaceMissing?: skip-run|fail }, post?: { script, when?: always|success|failure }, agent?: always|conditional|never, escalate?: { onFailure?, gate? } }. A script is { command, args?, shell?: bash|zsh|sh|powershell, timeoutS?: 1..600 (default 30), env? }. A gate (pre.gate and escalate.gate) is one arm: ' +
    GATE_ARMS_SHAPE +
    '. A pre script runs before the fire limits and can suppress the run (exit 2, unmatched gate, or a failed command under skip-run). A post script runs after the run reaches a terminal status. With agent=never the pre script is the whole job and no agent run starts (post still runs on the script result); with agent=conditional an agent run starts only when escalate matches (onFailure on a failed/timed-out script, or gate passed on the output). acknowledged is set to true automatically.',
  properties: {
    acknowledged: { type: 'boolean' },
    pre: {
      type: 'object',
      description:
        '{ script, gate?, onError?: skip-run|run-with-note|ignore, injectStdout?, onWorkspaceMissing?: skip-run|fail } — runs before the fire limits, gate arms are documented on the scripts field',
    },
    post: { type: 'object', description: '{ script, when?: always|success|failure }' },
    agent: {
      type: 'string',
      enum: ['always', 'conditional', 'never'],
      description: 'always | conditional (needs escalate) | never (the pre script is the job)',
    },
    escalate: {
      type: 'object',
      description:
        '{ onFailure?: boolean (default true), gate? } — agent=conditional needs at least one live rule; gate uses the same arms as the pre gate',
    },
  },
};

const WORKSPACE_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Workspace binding: { kind: inherit | thread | folder { path } | source { sourceId, subpath? } | worktree { sourceId, worktreeId, subpath? } }. Applies to the target thread.',
};

interface TargetFields {
  threadId?: string;
  agentId?: string;
  modeId?: string;
  workspace?: Record<string, unknown>;
  scripts?: Record<string, unknown>;
}

interface CreateInput extends TargetFields {
  addonId?: string;
  kind?: string;
  label: string;
  config?: Record<string, unknown>;
  instructions?: string;
  enabled?: boolean;
}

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

function scriptsOf(scripts: Record<string, unknown>): Record<string, unknown> {
  return scripts.pre === undefined && scripts.post === undefined
    ? {}
    : { ...scripts, acknowledged: true };
}

function targetOf(input: TargetFields, scope: CapabilityScope): Record<string, unknown> {
  const target: Record<string, unknown> = {
    threadId: input.threadId ?? scope.threadId,
    agentId: input.agentId ?? scope.agentId,
  };
  if (input.modeId !== undefined) {
    target.modeId = input.modeId;
  }
  if (input.workspace !== undefined) {
    target.workspace = input.workspace;
  }
  if (input.scripts !== undefined) {
    target.scripts = scriptsOf(input.scripts);
  }
  return target;
}

function targetPatchOf(input: TargetFields): Record<string, unknown> | undefined {
  const patch: Record<string, unknown> = {};
  if (input.threadId !== undefined) {
    patch.threadId = input.threadId;
  }
  if (input.agentId !== undefined) {
    patch.agentId = input.agentId;
  }
  if (input.modeId !== undefined) {
    patch.modeId = input.modeId;
  }
  if (input.workspace !== undefined) {
    patch.workspace = input.workspace;
  }
  if (input.scripts !== undefined) {
    patch.scripts = scriptsOf(input.scripts);
  }
  return Object.keys(patch).length === 0 ? undefined : patch;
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
          const items = deps.automations.listKinds(deps.resolveScope().orgId);
          return {
            items: addonId === undefined ? items : items.filter((k) => k.addonId === addonId),
          };
        }),
    }),
    tool('automation_list', {
      group: 'automations',
      description:
        'List trigger instances in the organization: instanceId, addonId, kind, label, enabled, instructions, config and target (thread, agent, workspace, scripts).',
      input: { type: 'object' },
      execute: () =>
        runGuard(async () => ({ items: deps.automations.list(deps.resolveScope().orgId) })),
    }),
    tool('automation_get', {
      group: 'automations',
      description:
        'Read one trigger instance with its full target, including pre/post scripts and their gate, plus the actions its kind publishes.',
      input: {
        type: 'object',
        properties: { instanceId: { type: 'string', minLength: 1 } },
        required: ['instanceId'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const instance = deps.automations.get(
            scope.orgId,
            (raw as { instanceId: string }).instanceId,
          );
          if (!instance) {
            return { error: 'trigger instance not found' };
          }
          return { instance };
        }),
    }),
    tool('automation_create', {
      group: 'automations',
      description:
        'Create a trigger instance: pass addonId+kind of an installed add-on (learn the config fields from automation_kind_list), or omit both to create a platform event subscription (kind "subscription", config { events, filters? } where events are comma-separated glob patterns from automation_events, e.g. "platform:issues:*, acme.github:pulls:*", and filters is an optional JSON string of dot-path matchers). A subscription fires when a catalog event matches a pattern (and the filters), waking the target thread with the event payload. Defaults threadId/agentId to the calling thread and agent. A thread can hold several trigger instances; all instances on one thread must share the same workspace (or all leave it unset), otherwise the host rejects the create with 422. Fires serialize through the thread queue: a fire while the thread is busy is queued and delivered later. Any workspace or scripts field is validated by the host. Non-empty scripts are acknowledged automatically.',
      input: {
        type: 'object',
        properties: {
          addonId: {
            type: 'string',
            minLength: 1,
            description:
              'Add-on providing the kind (from automation_kind_list). Omit together with kind to create a platform event subscription',
          },
          kind: {
            type: 'string',
            minLength: 1,
            description:
              'Trigger kind of the add-on. Omit together with addonId to create a platform event subscription',
          },
          label: { type: 'string', minLength: 1 },
          config: {
            type: 'object',
            description:
              'Kind config validated against its configFields; for a platform subscription { events: "comma-separated glob patterns", filters?: "JSON string of dot-path matchers" } — names come from automation_events',
          },
          instructions: { type: 'string' },
          threadId: { type: 'string' },
          agentId: { type: 'string' },
          modeId: { type: 'string' },
          workspace: WORKSPACE_SCHEMA,
          scripts: SCRIPTS_SCHEMA,
          enabled: { type: 'boolean' },
        },
        required: ['label'],
        additionalProperties: false,
      },
      execute: (raw) =>
        runGuard(async () => {
          const input = raw as CreateInput;
          const scope = deps.resolveScope();
          const instance = await deps.automations.create(scope.orgId, {
            ...(input.addonId === undefined ? {} : { addonId: input.addonId }),
            ...(input.kind === undefined ? {} : { kind: input.kind }),
            label: input.label,
            target: targetOf(input, scope),
            ...(input.config === undefined ? {} : { config: input.config }),
            ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
            ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
          });
          return { instance };
        }),
    }),
    tool('automation_update', {
      group: 'automations',
      description:
        'Update a trigger instance: label, config, instructions, enabled, or target fields (threadId/agentId/modeId/workspace/scripts). Target fields are merged into the stored target, so passing scripts alone changes only the scripts. Pass scripts: {} to clear pre/post scripts.',
      input: {
        type: 'object',
        properties: {
          instanceId: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1 },
          config: { type: 'object' },
          instructions: { type: 'string' },
          enabled: { type: 'boolean' },
          threadId: { type: 'string' },
          agentId: { type: 'string' },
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
          const instance = await deps.automations.update(deps.resolveScope().orgId, {
            instanceId: input.instanceId,
            ...(input.label === undefined ? {} : { label: input.label }),
            ...(input.config === undefined ? {} : { config: input.config }),
            ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
            ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
            ...(target === undefined ? {} : { target }),
          });
          return { instance };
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
