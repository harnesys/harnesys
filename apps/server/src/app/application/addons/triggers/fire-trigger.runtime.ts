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
import type { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import type { TriggerLimits } from './trigger-limits.ts';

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
