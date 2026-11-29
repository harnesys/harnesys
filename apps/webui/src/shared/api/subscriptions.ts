import type { TriggerInstanceView, WorkspaceRef } from '@harnesys/contracts';
import { addonBase, orgAddonTriggersQuery } from './addons';
import { apiJson } from './client';

/** Sentinel owner of the `subscription` trigger kind (WP-N4/N5 REST decision). */
export const PLATFORM_TRIGGER_ADDON_ID = 'platform';

export const SUBSCRIPTION_TRIGGER_ID = 'subscription';

export interface SubscriptionConfigBody {
  /** Comma-separated event name patterns. */
  events: string;
  /** Optional payload-matchers JSON: equality, value list, or { glob }. */
  filters?: string;
}

export interface SubscriptionThreadTargetBody {
  kind: 'thread';
  threadId: string;
  agentId: string;
  workspace?: WorkspaceRef;
}

export interface SubscriptionNotifyTargetBody {
  kind: 'notify';
  channel: string;
  recipient: Record<string, string>;
}

export type SubscriptionTargetBody = SubscriptionThreadTargetBody | SubscriptionNotifyTargetBody;

export interface SubscriptionUpsertBody {
  triggerId: string;
  label: string;
  config: SubscriptionConfigBody;
  target: SubscriptionTargetBody;
  enabled: boolean;
}

function subscriptionTriggersBase(orgId: string) {
  return `${addonBase(orgId, PLATFORM_TRIGGER_ADDON_ID)}/triggers`;
}

/** Subscription instances are platform trigger instances on the sentinel owner. */
export function subscriptionsQuery(orgId: string) {
  return orgAddonTriggersQuery(orgId, PLATFORM_TRIGGER_ADDON_ID);
}

export function createSubscriptionTrigger(
  orgId: string,
  body: SubscriptionUpsertBody,
): Promise<TriggerInstanceView> {
  return apiJson<TriggerInstanceView>(subscriptionTriggersBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function patchSubscriptionTrigger(
  orgId: string,
  instanceId: string,
  body: SubscriptionUpsertBody,
): Promise<TriggerInstanceView> {
  return apiJson<TriggerInstanceView>(
    `${subscriptionTriggersBase(orgId)}/${encodeURIComponent(instanceId)}`,
    { method: 'PATCH', body: JSON.stringify(body) },
  );
}
