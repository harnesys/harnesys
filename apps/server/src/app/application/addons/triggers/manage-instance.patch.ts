import type {
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';
import { emitInstanceChanged } from './trigger-instance-events.ts';
import { parseTarget } from './trigger-instance-json.ts';
import { TriggerRuntimeSync } from './trigger-runtime-sync.ts';
import type { TriggerTargetUnion } from './trigger-target.schema.ts';

export interface ApplyInstancePatchDeps {
  triggers: TriggerInstanceRepositoryPort;
  runtime: TriggerRuntimeSync;
  automationEvents: AutomationEventsPort;
  requireInstance: (orgId: string, instanceId: string) => Promise<TriggerInstanceRow>;
  assertTarget: (
    orgId: string,
    target: unknown,
    exceptInstanceId?: string,
  ) => Promise<TriggerTargetUnion>;
}

export interface ApplyInstancePatchInput {
  orgId: string;
  current: TriggerInstanceRow;
  effective: TriggerInstancePatch;
  patchedTarget?: TriggerTargetUnion;
}

export async function applyInstancePatch(
  deps: ApplyInstancePatchDeps,
  input: ApplyInstancePatchInput,
): Promise<void> {
  const { orgId, current, effective, patchedTarget } = input;
  const disabling = effective.enabled === false && current.enabled;
  const enabling = effective.enabled === true && !current.enabled;
  if (disabling) {
    await deps.runtime.stop(current.id, orgId, current.addonId, 'paused');
  }
  await assertEnableAllowed(deps, { orgId, current, effective, enabling, patchedTarget });
  const nextPatch =
    patchedTarget === undefined
      ? effective
      : { ...effective, targetJson: JSON.stringify(patchedTarget) };
  await deps.triggers.update(orgId, current.id, nextPatch);
  const contentChanged =
    effective.label !== undefined ||
    effective.configJson !== undefined ||
    effective.instructions !== undefined ||
    patchedTarget !== undefined;
  await resyncAfterPatch(deps, { orgId, current, contentChanged, enabling });
  emitInstanceChanged(deps.automationEvents, orgId, current.addonId, current.triggerId, 'changed');
}

interface AssertEnableInput {
  orgId: string;
  current: TriggerInstanceRow;
  effective: TriggerInstancePatch;
  enabling: boolean;
  patchedTarget?: TriggerTargetUnion;
}

async function assertEnableAllowed(
  deps: ApplyInstancePatchDeps,
  input: AssertEnableInput,
): Promise<void> {
  if (!input.enabling || input.patchedTarget !== undefined) {
    return;
  }
  await deps.assertTarget(
    input.orgId,
    parseTarget(input.effective.targetJson ?? input.current.targetJson),
    input.current.id,
  );
}

interface ResyncInput {
  orgId: string;
  current: TriggerInstanceRow;
  contentChanged: boolean;
  enabling: boolean;
}

async function resyncAfterPatch(deps: ApplyInstancePatchDeps, input: ResyncInput): Promise<void> {
  const { orgId, current, contentChanged, enabling } = input;
  const resynced = await deps.requireInstance(orgId, current.id);
  if (!resynced.enabled || (!contentChanged && !enabling)) {
    return;
  }
  try {
    await deps.runtime.start(resynced);
  } catch (error) {
    await deps.triggers.update(orgId, current.id, { enabled: false });
    await deps.runtime.stop(current.id, orgId, current.addonId, 'paused');
    emitInstanceChanged(
      deps.automationEvents,
      orgId,
      current.addonId,
      current.triggerId,
      'changed',
    );
    throw error;
  }
}
