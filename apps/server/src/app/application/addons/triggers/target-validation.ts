import { AddonException } from '../../../domain/addons/errors.ts';
import { NotificationChannelCatalogPort } from '../../../domain/addons/ports/notification-channel-catalog.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { validateConfigFields } from '../../../domain/addons/trigger-config.ts';
import { ThreadAgentRepositoryPort } from '../../../domain/thread/thread-agent-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { triggerInstanceThreadId } from '../../threads/trigger-thread-binding.ts';
import type {
  NotifyTriggerTarget,
  TriggerTarget,
  TriggerTargetUnion,
} from './trigger-target.schema.ts';
import { scriptsIssueMessages, TriggerTargetUnionSchema } from './trigger-target.schema.ts';

export interface TargetValidationDeps {
  threads: ThreadRepositoryPort;
  threadAgents: ThreadAgentRepositoryPort;
  triggers: TriggerInstanceRepositoryPort;
  channels: NotificationChannelCatalogPort;
}

export function assertStoredTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: unknown,
  exceptInstanceId?: string,
): TriggerTargetUnion {
  const parsed = TriggerTargetUnionSchema.safeParse(target);
  if (!parsed.success) {
    const scriptsIssues = scriptsIssueMessages(parsed.error);
    throw new AddonException(
      'invalid_params',
      422,
      scriptsIssues.length === 0
        ? 'target must be an object with threadId, agentId, optional modeId, workspace and scripts, or kind "notify" with channel and recipient'
        : scriptsIssues.join('; '),
    );
  }
  if (parsed.data.kind === 'notify') {
    return assertNotifyTarget(deps, orgId, parsed.data);
  }
  return assertThreadTarget(deps, orgId, parsed.data, exceptInstanceId);
}

function assertNotifyTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: NotifyTriggerTarget,
): NotifyTriggerTarget {
  const channels = deps.channels.channels(orgId);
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

function assertThreadTarget(
  deps: TargetValidationDeps,
  orgId: string,
  target: TriggerTarget,
  exceptInstanceId?: string,
): TriggerTarget {
  const thread = deps.threads.findById(orgId, target.threadId);
  if (!thread || thread.orgId !== orgId) {
    throw new AddonException('invalid_params', 422, 'target.threadId not found');
  }
  if (target.workspace !== undefined && (thread.kind === 'issue' || thread.kind === 'group')) {
    throw new AddonException(
      'invalid_params',
      422,
      `target.workspace is not supported for ${thread.kind} threads`,
    );
  }
  const members = deps.threadAgents.listByThread(orgId, thread.id);
  if (!members.some((member) => member.agentId === target.agentId)) {
    throw new AddonException('invalid_params', 422, 'target.agentId is not a thread member');
  }
  const conflicting = deps.triggers
    .list(orgId)
    .find(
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
