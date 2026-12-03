import type { NotificationDispatchPort } from '../../../domain/addons/ports/notification-dispatch.port.ts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { NotificationTargetResolution } from '../../notifications/notification-target.resolver.ts';
import type { FireTriggerInput } from './fire-trigger.use-case.ts';
import type { NotifyTriggerTarget } from './trigger-target.schema.ts';

export interface DeliverNotifyInput {
  input: FireTriggerInput;
  instance: TriggerInstanceRow;
  target: NotifyTriggerTarget;
  now: number;
  recipients: NotificationTargetResolution | null;
}

export async function deliverNotify(
  port: NotificationDispatchPort,
  params: DeliverNotifyInput,
): Promise<'notified' | 'failed'> {
  const { input, instance, target, now, recipients } = params;
  return await port.deliver({
    orgId: input.orgId,
    instanceId: input.instanceId,
    channel: target.channel,
    recipient: target.recipient,
    ...(recipients === null ? {} : { recipientActorIds: recipients.actorIds }),
    deliveryKey: `${input.instanceId}:${input.runKey}`,
    title: input.title ?? instance.label,
    text: input.text ?? '',
    fields: input.fields ?? [],
    event: {
      name: input.title ?? `${input.addonId}.${instance.triggerId}`,
      occurredAt: new Date(now).toISOString(),
    },
  });
}
