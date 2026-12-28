import type { ThreadKind } from '@harnesys/contracts';
import { NotificationTargetSchema } from '@harnesys/contracts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AddonException } from '../../../domain/addons/errors.ts';
import { NotificationChannelCatalogPort } from '../../../domain/addons/ports/notification-channel-catalog.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { validateConfigFields } from '../../../domain/addons/trigger-config.ts';

import { NotificationTargetUnresolved } from '../../../domain/notifications/notification.error.ts';
import { INBOX_CHANNEL } from '../../../domain/notifications/notification.ts';
import { isMultiAgentThreadKind } from '../../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../../domain/thread/thread-roster.ts';
import { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import {
  NOTIFICATION_TARGET_SUMMARY,
  NotificationTargetResolver,
} from '../../notifications/notification-target.resolver.ts';
import { loadThreadRoster } from '../../threads/thread-roster.helpers.ts';
import { triggerInstanceThreadId } from '../../threads/trigger-thread-binding.ts';
import type {
  NotifyTriggerTarget,
  ScriptTriggerTarget,
  TriggerTarget,
  TriggerTargetUnion,
  WorkflowTriggerTarget,
} from './trigger-target.schema.ts';
import { scriptsIssueMessages, TriggerTargetUnionSchema } from './trigger-target.schema.ts';
import type { WorkflowTriggerStartPort } from './workflow-target.ts';

export interface TargetValidationDeps {
  threads: ThreadRepositoryPort;
  threadMembers: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  triggers: TriggerInstanceRepositoryPort;
  channels: NotificationChannelCatalogPort;
  notificationTargets: NotificationTargetResolver;
  workspace: TriggerWorkspacePort;
  workflow: WorkflowTriggerStartPort;
}

export async function assertStoredTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: unknown,
  exceptInstanceId?: string,
): Promise<TriggerTargetUnion> {
  const parsed = TriggerTargetUnionSchema.safeParse(target);
  if (!parsed.success) {
    const scriptsIssues = scriptsIssueMessages(parsed.error);
    throw new AddonException(
      'invalid_params',
      422,
      scriptsIssues.length === 0
        ? 'target must be an object with threadId, agentId, optional modeId, workspace and scripts, kind "script" with workspace and scripts, kind "notify" with channel and recipient, or kind "workflow" with workflowId, optional workflowVersion and args'
        : scriptsIssues.join('; '),
    );
  }
  if (parsed.data.kind === 'notify') {
    return await assertNotifyTarget(deps, orgId, parsed.data);
  }
  if (parsed.data.kind === 'script') {
    return await assertScriptTarget(deps, orgId, parsed.data);
  }
  if (parsed.data.kind === 'workflow') {
    return await assertWorkflowTarget(deps, orgId, parsed.data);
  }
  return assertThreadTarget(deps, orgId, parsed.data, exceptInstanceId);
}

async function assertWorkflowTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: WorkflowTriggerTarget,
): Promise<WorkflowTriggerTarget> {
  try {
    await deps.workflow.assertStartable({
      orgId,
      workflowId: target.workflowId,
      ...(target.workflowVersion === undefined ? {} : { workflowVersion: target.workflowVersion }),
    });
  } catch (error) {
    if (error instanceof AddonException) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AddonException('invalid_params', 422, `target.workflowId rejected: ${message}`);
  }
  return target;
}

async function assertScriptTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: ScriptTriggerTarget,
): Promise<ScriptTriggerTarget> {
  try {
    await deps.workspace.assert({ orgId, workspace: target.workspace });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new AddonException('invalid_params', 422, `target.workspace rejected: ${message}`);
  }
  return target;
}

async function assertNotifyTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: NotifyTriggerTarget,
): Promise<NotifyTriggerTarget> {
  const channels = await deps.channels.channels(orgId);
  const channel = channels.find((entry) => entry.kind === target.channel);
  if (channel === undefined) {
    throw new AddonException(
      'invalid_params',
      422,
      `unknown notification channel: ${target.channel} — valid channels: ${channels
        .map((entry) => entry.kind)
        .join(', ')}; connect the channel add-on first if it is missing`,
    );
  }
  if (target.channel === INBOX_CHANNEL) {
    const parsed = NotificationTargetSchema.safeParse(target.recipient);
    if (!parsed.success) {
      throw new AddonException('invalid_params', 422, NOTIFICATION_TARGET_SUMMARY, {
        issues: parsed.error.issues,
      });
    }
    try {
      await deps.notificationTargets.resolve(orgId, parsed.data);
    } catch (error) {
      if (error instanceof NotificationTargetUnresolved) {
        throw new AddonException('invalid_params', 422, error.message, error.details);
      }
      throw error;
    }
    return target;
  }
  const issues = validateConfigFields(channel.configFields, target.recipient);
  if (issues.length > 0) {
    throw new AddonException(
      'invalid_params',
      422,
      `target.recipient rejected for channel ${target.channel}: ${issues.join('; ')}`,
    );
  }
  return target;
}

async function assertThreadTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: TriggerTarget,
  exceptInstanceId?: string,
): Promise<TriggerTarget> {
  const thread = await deps.threads.findById(orgId, target.threadId);
  if (!thread || thread.orgId !== orgId) {
    throw new AddonException(
      'invalid_params',
      422,
      `target.threadId not found: thread ${target.threadId} no longer exists; retarget the automation to an existing thread (automation_update threadId) or switch it to notify (targetKind "notify"), or delete it`,
    );
  }
  if ((thread.archivedAt ?? null) !== null) {
    throw new AddonException(
      'invalid_params',
      422,
      `target.threadId is archived: thread ${target.threadId} is archived; restore the thread or retarget the automation to an active thread (automation_update threadId)`,
    );
  }
  if (target.workspace !== undefined && (thread.kind === 'issue' || thread.kind === 'group')) {
    throw new AddonException(
      'invalid_params',
      422,
      `target.workspace is not supported for ${thread.kind} threads`,
    );
  }
  const members = agentMembersOf(
    await loadThreadRoster({ members: deps.threadMembers, actors: deps.actors }, orgId, thread.id),
  );
  if (!members.some((member) => member.agentId === target.agentId)) {
    throw new AddonException(
      'invalid_params',
      422,
      notMemberMessage(thread.kind, thread.id, target.agentId, members),
      {
        threadId: thread.id,
        threadKind: thread.kind,
        targetAgentId: target.agentId,
        memberAgentIds: members.map((member) => member.agentId),
      },
    );
  }
  const conflicting = (await deps.triggers.list(orgId)).find(
    (instance) =>
      instance.id !== exceptInstanceId &&
      triggerInstanceThreadId(instance) === thread.id &&
      !sameWorkspace(workspaceOf(instance.targetJson), target.workspace),
  );
  if (conflicting) {
    throw new AddonException(
      'invalid_params',
      422,
      `all triggers on one thread must share the same workspace (or none): instance ${conflicting.id} binds this thread with a different workspace`,
    );
  }
  return target;
}

function notMemberMessage(
  kind: ThreadKind,
  threadId: string,
  agentId: string,
  members: readonly { agentId: string }[],
): string {
  if (!isMultiAgentThreadKind(kind)) {
    const current = members[0]?.agentId ?? 'none';
    return (
      `target.agentId is not a thread member: ${kind} thread ${threadId} is personal and holds exactly one agent (${current}). ` +
      `A trigger there can only run that agent; point it at a thread owned by agent ${agentId} ` +
      '(automation_create with targetKind "new" and that agentId creates the dedicated thread) or at a group thread that includes the agent'
    );
  }
  const memberIds = members.map((member) => member.agentId).join(', ') || 'none';
  return (
    `target.agentId is not a thread member: agent ${agentId} is not a member of group thread ${threadId} ` +
    `(members: ${memberIds}); add the agent there in Thread settings → Members (owner action)`
  );
}

export async function applyTargetWorkspace(
  workspace: TriggerWorkspacePort,
  orgId: string,
  target: TriggerTarget,
): Promise<void> {
  if (target.workspace === undefined) {
    return;
  }
  try {
    await workspace.apply({ orgId, threadId: target.threadId, workspace: target.workspace });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new AddonException('invalid_params', 422, `target.workspace rejected: ${message}`);
  }
}

export function workspaceOf(targetJson: string): unknown {
  try {
    const parsed: unknown = JSON.parse(targetJson);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>).workspace
      : undefined;
  } catch {
    return undefined;
  }
}

export function sameWorkspace(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}
