import type { NotificationField } from '@harnesys/contracts';
import type {
  AddonCallPort,
  NotificationDeliverParams,
} from '../../domain/addons/ports/addon-call.port.ts';
import type { BindingRepositoryPort } from '../../domain/addons/ports/binding-repository.port.ts';
import type { InstanceSupervisorPort } from '../../domain/addons/ports/instance-supervisor.port.ts';
import type { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import { type ChannelConnectionState, channelConnectionState } from './channel-connection.ts';

export const NOTIFICATION_DELIVER_TIMEOUT_MS = 10_000;

export interface AddonChannelDeliveryDeps {
  orgAddons: OrgAddonRepositoryPort;
  bindings: BindingRepositoryPort;
  supervisor: InstanceSupervisorPort;
  calls: AddonCallPort;
}

export interface AddonChannelDeliveryInput {
  orgId: string;
  addonId: string;
  connection: string | undefined;
  channelKind: string;
  recipient: Record<string, string>;
  title: string;
  text: string;
  fields: NotificationField[];
  event: { name: string; occurredAt: string };
  instanceId: string;
}

export type AddonChannelDeliveryOutcome =
  | { outcome: 'delivered' }
  | { outcome: 'not_connected'; state: Exclude<ChannelConnectionState, 'connected'> }
  | { outcome: 'failed'; error: unknown };

export async function deliverAddonChannel(
  deps: AddonChannelDeliveryDeps,
  input: AddonChannelDeliveryInput,
): Promise<AddonChannelDeliveryOutcome> {
  const state = await channelConnectionState(
    input.orgId,
    input.addonId,
    input.connection,
    deps.orgAddons,
    deps.bindings,
  );
  if (state !== 'connected') {
    return { outcome: 'not_connected', state };
  }
  const params: NotificationDeliverParams = {
    channelKind: input.channelKind,
    recipient: input.recipient,
    title: input.title,
    text: input.text,
    fields: input.fields,
    event: input.event,
    instanceId: input.instanceId,
  };
  try {
    await deps.supervisor.ensureRunning(
      input.orgId,
      input.addonId,
      `notification:${input.channelKind}`,
    );
    await deps.calls.notificationDeliver(input.orgId, input.addonId, params, {
      timeoutMs: NOTIFICATION_DELIVER_TIMEOUT_MS,
    });
    return { outcome: 'delivered' };
  } catch (error) {
    return { outcome: 'failed', error };
  }
}
