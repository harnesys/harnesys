import type { Logger } from '@harnesys/brix';
import type { WorkspaceRef } from '@harnesys/contracts';
import { TriggerDescriptorSchema } from '@harnesys/sdk';
import {
  PLATFORM_SUBSCRIPTION_DESCRIPTOR,
  PLATFORM_TRIGGER_OWNER,
} from '../../../domain/addons/platform-trigger.ts';
import type { ContributionRegistryPort } from '../../../domain/addons/ports/contribution-registry.port.ts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { SourcePathUnavailableException } from '../../../domain/source/source-path.error.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import { triggerInstanceThreadId } from '../../threads/trigger-thread-binding.ts';
import type { FireWindowTracker, TriggerLimits } from './trigger-limits.ts';
import type { TriggerOnceService } from './trigger-once.service.ts';

const NO_LIMITS: TriggerLimits = {};

export async function applyTriggerWorkspace(input: {
  logger: Logger;
  triggerWorkspace: TriggerWorkspacePort;
  orgId: string;
  threadId: string;
  workspace: WorkspaceRef;
}): Promise<void> {
  try {
    await input.triggerWorkspace.apply({
      orgId: input.orgId,
      threadId: input.threadId,
      workspace: input.workspace,
    });
  } catch (error) {
    if (error instanceof SourcePathUnavailableException) {
      throw error;
    }
    input.logger.warn(
      {
        orgId: input.orgId,
        threadId: input.threadId,
        error: error instanceof Error ? error.message : String(error),
      },
      'trigger workspace apply failed, keeping the current thread binding',
    );
  }
}

export function resolveTriggerLimits(input: {
  registry: ContributionRegistryPort;
  orgId: string;
  instance: TriggerInstanceRow;
}): TriggerLimits {
  if (input.instance.addonId === PLATFORM_TRIGGER_OWNER) {
    return PLATFORM_SUBSCRIPTION_DESCRIPTOR.limits ?? NO_LIMITS;
  }
  const record = input.registry
    .contributions(input.orgId, 'trigger')
    .find((entry) => entry.descriptor.kind === input.instance.triggerId);
  if (!record) {
    return NO_LIMITS;
  }
  const parsed = TriggerDescriptorSchema.pick({ limits: true }).safeParse(record.descriptor);
  return parsed.success ? (parsed.data.limits ?? NO_LIMITS) : NO_LIMITS;
}

export async function resolveFireSuppression(input: {
  threads: ThreadRepositoryPort | undefined;
  registry: ContributionRegistryPort;
  tracker: FireWindowTracker;
  once: TriggerOnceService;
  orgId: string;
  instance: TriggerInstanceRow;
  isNotify: boolean;
  now: number;
}): Promise<string | null> {
  if (
    !input.isNotify &&
    (await isArchivedThreadTarget(input.threads, input.orgId, input.instance))
  ) {
    return 'archived_thread';
  }
  const limits = resolveTriggerLimits({
    registry: input.registry,
    orgId: input.orgId,
    instance: input.instance,
  });
  if (!input.tracker.allow(input.instance.id, limits, input.now)) {
    return 'limits';
  }
  if (input.instance.once && !(await input.once.claim(input.instance))) {
    return 'already-fired';
  }
  return null;
}

export async function isArchivedThreadTarget(
  threads: ThreadRepositoryPort | undefined,
  orgId: string,
  instance: TriggerInstanceRow,
): Promise<boolean> {
  if (threads === undefined) {
    return false;
  }
  const threadId = triggerInstanceThreadId(instance);
  if (threadId === undefined) {
    return false;
  }
  const thread = await threads.findById(orgId, threadId);
  return thread !== undefined && (thread.archivedAt ?? null) !== null;
}
