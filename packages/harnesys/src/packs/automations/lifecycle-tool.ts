import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from '../issues/run-guard.ts';
import type { AutomationToolsDeps } from './schemas.ts';
import { withWorkspaceView } from './workspace.ts';

export const AUTOMATION_LIFECYCLE_ACTIONS = [
  'set_enabled',
  'archive',
  'unarchive',
  'delete',
] as const;
export type AutomationLifecycleAction = (typeof AUTOMATION_LIFECYCLE_ACTIONS)[number];

interface LifecycleInput {
  action?: unknown;
  instanceId?: unknown;
  enabled?: unknown;
  confirm?: unknown;
}

const ACTION_FIELDS: Record<AutomationLifecycleAction, readonly string[]> = {
  set_enabled: ['instanceId', 'enabled'],
  archive: ['instanceId'],
  unarchive: ['instanceId'],
  delete: ['instanceId', 'confirm'],
};

function lifecycleSideEffect(action: unknown): SideEffect {
  return action === 'delete' ? 'destructive' : 'write';
}

function hasLifecycleAction(value: unknown): value is AutomationLifecycleAction {
  return (
    typeof value === 'string' &&
    (AUTOMATION_LIFECYCLE_ACTIONS as readonly unknown[]).includes(value)
  );
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${AUTOMATION_LIFECYCLE_ACTIONS.join(', ')}. Use action "set_enabled" with enabled true|false to pause or resume an instance, "archive" to stop and hide it reversibly, "unarchive" to restore it, or "delete" with confirm=true to remove it permanently.`;
}

function rejectFieldsForAction(input: LifecycleInput, action: AutomationLifecycleAction): void {
  const allowed = new Set<string>(ACTION_FIELDS[action]);
  const rejected = Object.keys(input).filter((key) => key !== 'action' && !allowed.has(key));
  if (rejected.length > 0) {
    throw new Error(
      `automation_lifecycle action "${action}" does not accept ${rejected.join(', ')}; valid fields for "${action}": ${['action', ...allowed].join(', ')}`,
    );
  }
}

function requireInstanceId(action: AutomationLifecycleAction, input: LifecycleInput): string {
  if (typeof input.instanceId !== 'string' || input.instanceId.length === 0) {
    throw new Error(
      `automation_lifecycle action "${action}" requires instanceId (string from automation_list); retry with a valid instanceId.`,
    );
  }
  return input.instanceId;
}

async function executeLifecycle(deps: AutomationToolsDeps, raw: unknown): Promise<unknown> {
  const input = (raw ?? {}) as LifecycleInput;
  const action = input.action;
  if (!hasLifecycleAction(action)) {
    throw new Error(invalidActionError(action));
  }
  rejectFieldsForAction(input, action);
  const instanceId = requireInstanceId(action, input);
  const scope = deps.resolveScope();
  if (action === 'set_enabled') {
    if (typeof input.enabled !== 'boolean') {
      throw new Error(
        'automation_lifecycle action "set_enabled" requires enabled (boolean); retry with enabled true to resume or false to pause.',
      );
    }
    await deps.automations.setEnabled(scope.orgId, instanceId, input.enabled);
    return { ok: true, instanceId, enabled: input.enabled };
  }
  if (action === 'archive') {
    await deps.automations.archive(scope.orgId, instanceId);
    return { ok: true, instanceId, archived: true };
  }
  if (action === 'unarchive') {
    await deps.automations.restore(scope.orgId, instanceId);
    const instance = await deps.automations.get(scope.orgId, instanceId);
    return {
      ok: true,
      instance: instance === null ? null : await withWorkspaceView(deps, scope, instance),
      archived: false,
    };
  }
  if (!input.confirm) {
    return { error: 'confirm=true is required to delete a trigger instance' };
  }
  await deps.automations.remove(scope.orgId, instanceId);
  return { ok: true, instanceId, deleted: true };
}

export function createAutomationLifecycleTool(deps: AutomationToolsDeps): ToolDefinition {
  return tool('automation_lifecycle', {
    group: 'automations',
    sideEffect: 'destructive',
    sideEffectFor: (input) => lifecycleSideEffect((input as LifecycleInput | undefined)?.action),
    description:
      'Manage the lifecycle of a trigger instance by action. action "set_enabled" (instanceId, enabled) pauses or resumes it; a paused instance keeps its config, target and scripts and fires nothing until resumed. action "archive" stops it, hides it from the live list and keeps its config, target, scripts and fire journal; reversible with action "unarchive", which returns it to the enabled/paused state it had before archiving (a one-shot instance stays one-shot; set once=false with automation_update to make it recurring). action "delete" removes it permanently (also works on archived rows) and requires confirm=true; archive first for an auditable, reversible stop. One-shot instances archive themselves after the first accepted fire.',
    input: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...AUTOMATION_LIFECYCLE_ACTIONS],
          description:
            'set_enabled = pause or resume an instance (needs enabled); archive = stop and hide it reversibly; unarchive = restore an archived instance to its previous enabled/paused state; delete = remove it permanently (destructive, needs confirm=true).',
        },
        instanceId: { type: 'string', minLength: 1 },
        enabled: {
          type: 'boolean',
          description:
            'set_enabled: true resumes the instance, false pauses it. Required for set_enabled.',
        },
        confirm: {
          type: 'boolean',
          description: 'delete: must be true; permanent removal of the instance.',
        },
      },
      required: ['action', 'instanceId'],
      additionalProperties: false,
    },
    execute: (raw) => runGuard(() => executeLifecycle(deps, raw)),
  });
}
