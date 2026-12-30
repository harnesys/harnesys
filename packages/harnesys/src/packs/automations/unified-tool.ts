import type { JsonSchema } from '../../domain/json-schema.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';

export const AUTOMATION_TOOL_ACTIONS = [
  'kind_list',
  'list',
  'get',
  'create',
  'update',
  'invoke',
  'set_enabled',
  'archive',
  'unarchive',
  'delete',
  'events',
  'fires',
  'script_runs',
  'script_test',
] as const;
export type AutomationToolAction = (typeof AUTOMATION_TOOL_ACTIONS)[number];

const READ_ACTIONS: readonly AutomationToolAction[] = [
  'kind_list',
  'list',
  'get',
  'events',
  'fires',
  'script_runs',
];

function isAutomationAction(value: unknown): value is AutomationToolAction {
  return (
    typeof value === 'string' && (AUTOMATION_TOOL_ACTIONS as readonly string[]).includes(value)
  );
}

function mustTool(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (found === undefined) {
    throw new Error(`automation unified tool requires ${name}`);
  }
  return found;
}

function propertiesOf(tools: readonly ToolDefinition[], name: string): Record<string, JsonSchema> {
  return (mustTool(tools, name).input.properties ?? {}) as Record<string, JsonSchema>;
}

function fieldNames(tools: readonly ToolDefinition[], name: string): string[] {
  return Object.keys(propertiesOf(tools, name)).filter((key) => key !== 'action');
}

function requiredProperty(props: Record<string, JsonSchema>, key: string): JsonSchema {
  const found = props[key];
  if (found === undefined) {
    throw new Error(`automation unified tool requires property ${key}`);
  }
  return found;
}

function actionFieldsOf(tools: readonly ToolDefinition[]): Record<AutomationToolAction, string[]> {
  return {
    kind_list: fieldNames(tools, 'automation_kind_list'),
    list: fieldNames(tools, 'automation_list'),
    get: fieldNames(tools, 'automation_get'),
    create: fieldNames(tools, 'automation_create'),
    update: fieldNames(tools, 'automation_update'),
    invoke: ['instanceId', 'operation', 'input'],
    set_enabled: ['instanceId', 'enabled'],
    archive: ['instanceId'],
    unarchive: ['instanceId'],
    delete: ['instanceId', 'confirm'],
    events: ['name'],
    fires: ['instanceId', 'limit', 'outcome', 'since'],
    script_runs: ['instanceId', 'limit'],
    script_test: fieldNames(tools, 'automation_script_test'),
  };
}

const REQUIRED_FIELDS: Record<AutomationToolAction, readonly string[]> = {
  kind_list: [],
  list: [],
  get: ['instanceId'],
  create: [],
  update: ['instanceId'],
  invoke: ['instanceId', 'operation'],
  set_enabled: ['instanceId', 'enabled'],
  archive: ['instanceId'],
  unarchive: ['instanceId'],
  delete: ['instanceId'],
  events: [],
  fires: [],
  script_runs: ['instanceId'],
  script_test: ['instanceId', 'script'],
};

function sideEffectForAction(action: unknown): SideEffect {
  if (isAutomationAction(action) && READ_ACTIONS.includes(action)) {
    return 'read';
  }
  return action === 'delete' ? 'destructive' : 'write';
}

function assertKnownAction(action: unknown): asserts action is AutomationToolAction {
  if (!isAutomationAction(action)) {
    throw new Error(
      `unknown action: ${JSON.stringify(action)}; valid actions: ${AUTOMATION_TOOL_ACTIONS.join(', ')}`,
    );
  }
}

function rejectUnsupportedFields(
  action: AutomationToolAction,
  input: Record<string, unknown>,
  fields: Record<AutomationToolAction, string[]>,
): void {
  const allowed = new Set(fields[action]);
  const rejected = Object.keys(input).filter((key) => key !== 'action' && !allowed.has(key));
  if (rejected.length > 0) {
    throw new Error(
      `automation action "${action}" does not accept ${rejected.join(', ')}; valid fields for "${action}": ${['action', ...fields[action]].join(', ')}`,
    );
  }
}

function requireFields(action: AutomationToolAction, input: Record<string, unknown>): void {
  const missing = REQUIRED_FIELDS[action].filter((key) => {
    const value = input[key];
    return value === undefined || value === null || value === '';
  });
  if (missing.length > 0) {
    throw new Error(`automation action "${action}" requires ${missing.join(', ')}`);
  }
}

function logsLimitOf(action: AutomationToolAction, input: Record<string, unknown>): void {
  if (action !== 'fires' && action !== 'script_runs') {
    return;
  }
  const limit = input.limit;
  if (limit !== undefined && (typeof limit !== 'number' || limit < 1 || limit > 100)) {
    throw new Error(`automation action "${action}" limit must be 1..100`);
  }
}

function fieldsWithoutAction(input: Record<string, unknown>): Record<string, unknown> {
  const { action: _action, ...fields } = input;
  return fields;
}

function delegatedCallOf(
  action: AutomationToolAction,
  input: Record<string, unknown>,
): { toolName: string; input: Record<string, unknown> } {
  const fields = fieldsWithoutAction(input);
  switch (action) {
    case 'kind_list':
      return { toolName: 'automation_kind_list', input: fields };
    case 'list':
      return { toolName: 'automation_list', input: fields };
    case 'get':
      return { toolName: 'automation_get', input: fields };
    case 'create':
      return { toolName: 'automation_create', input: fields };
    case 'update':
      return { toolName: 'automation_update', input: fields };
    case 'invoke': {
      const { operation, ...rest } = fields;
      return { toolName: 'automation_action', input: { ...rest, action: operation } };
    }
    case 'set_enabled':
    case 'archive':
    case 'unarchive':
    case 'delete':
      return { toolName: 'automation_lifecycle', input: { ...fields, action } };
    case 'events':
    case 'fires':
    case 'script_runs':
      return { toolName: 'automation_logs', input: { ...fields, action } };
    case 'script_test':
      return { toolName: 'automation_script_test', input: fields };
  }
}

function unifiedInputSchema(tools: readonly ToolDefinition[]): JsonSchema {
  const createProps = propertiesOf(tools, 'automation_create');
  const updateProps = propertiesOf(tools, 'automation_update');
  const actionProps = propertiesOf(tools, 'automation_action');
  const lifecycleProps = propertiesOf(tools, 'automation_lifecycle');
  const logsProps = propertiesOf(tools, 'automation_logs');
  const scriptTestProps = propertiesOf(tools, 'automation_script_test');
  return {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: [...AUTOMATION_TOOL_ACTIONS],
        description:
          'Operation: kind_list | list | get | create | update | invoke | set_enabled | archive | unarchive | delete | events | fires | script_runs | script_test.',
      },
      ...createProps,
      ...updateProps,
      addonId: {
        type: 'string',
        minLength: 1,
        description:
          'kind_list: filter by add-on; create: add-on providing the kind (omit with kind for a platform event subscription).',
      },
      archived: {
        type: 'boolean',
        description: 'list: true lists archived instances instead of live ones.',
      },
      compact: {
        type: 'boolean',
        description: 'kind_list/list: omit heavy fields. Default false.',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 200,
        description:
          'kind_list/list: page size 1..200 (default 50); fires/script_runs: 1..100 (default 20).',
      },
      offset: {
        type: 'integer',
        minimum: 0,
        description: 'kind_list/list: rows to skip (default 0).',
      },
      instanceId: {
        type: 'string',
        minLength: 1,
        description: 'Trigger instance id (from action list or get).',
      },
      operation: {
        ...requiredProperty(actionProps, 'action'),
        description:
          'invoke: add-on operation name from kind_list/get actions (status, test, deliveries, rotate_secret, ...).',
      },
      input: requiredProperty(actionProps, 'input'),
      confirm: requiredProperty(lifecycleProps, 'confirm'),
      enabled: {
        type: 'boolean',
        description: 'create/update: enabled state; set_enabled: true resumes, false pauses.',
      },
      name: requiredProperty(logsProps, 'name'),
      outcome: requiredProperty(logsProps, 'outcome'),
      since: requiredProperty(logsProps, 'since'),
      script: requiredProperty(scriptTestProps, 'script'),
      gate: requiredProperty(scriptTestProps, 'gate'),
    },
    required: ['action'],
    additionalProperties: false,
  };
}

export function createAutomationUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  const fields = actionFieldsOf(tools);
  return tool('automation', {
    group: 'automations',
    sideEffect: 'destructive',
    sideEffectFor: (input) =>
      sideEffectForAction((input as { action?: unknown } | undefined)?.action),
    description:
      'Manage automations through one flat action tool: action selects the operation and the listed fields are its arguments.\n' +
      'kind_list: installed add-on trigger kinds (addonId?, compact?, limit?, offset?).\n' +
      'list: trigger instances (archived?, compact?, limit?, offset?).\n' +
      'get: one instance (instanceId).\n' +
      'create: trigger instance, or platform subscription when addonId+kind are omitted (label, targetKind, addonId?, kind?, config?, instructions?, workspace?, scripts?, once?, clientKey?, target fields; items batch 1-20). Target kinds: current | new | existing | script | notify | workflow; notify takes channel+recipient, workflow takes workflowId/workflowVersion/args.\n' +
      'update: patch one instance (instanceId; label?, config?, instructions?, enabled?, once?, target fields; targetKind replaces the target).\n' +
      'invoke: invoke an add-on kind operation (instanceId, operation, input?).\n' +
      'set_enabled: pause/resume (instanceId, enabled).\n' +
      'archive: stop and hide reversibly (instanceId).\n' +
      'unarchive: restore an archived instance (instanceId).\n' +
      'delete: permanent removal (instanceId, confirm=true; destructive, also archived rows).\n' +
      'events: platform event catalog (name? returns payload schema).\n' +
      'fires: 7-day fire journal (instanceId?, outcome?, since?, limit 1-100).\n' +
      'script_runs: instance script runs (instanceId, limit 1-100).\n' +
      'script_test: dry-run pre-script and gate (instanceId, script, gate?).\n' +
      'Call action "kind_list" before "create" and build config from configFields. Same operations and results as the standalone automation_* tools; both formats remain supported.',
    input: unifiedInputSchema(tools),
    execute: (raw, ctx) =>
      runGuard(async () => {
        const input = (raw ?? {}) as Record<string, unknown>;
        assertKnownAction(input.action);
        const action = input.action;
        rejectUnsupportedFields(action, input, fields);
        requireFields(action, input);
        logsLimitOf(action, input);
        const call = delegatedCallOf(action, input);
        return await mustTool(tools, call.toolName).execute(call.input, ctx);
      }),
  });
}
