import type { TriggerDescriptor } from '@harnesys/sdk';
import { AddonException } from './errors.ts';

export { PLATFORM_TRIGGER_OWNER } from '@harnesys/contracts';

export const PLATFORM_TRIGGER_VERSION = '1.0.0';

export interface PlatformSubscriptionConfig {
  events: string;
  filters?: string;
}

export const PLATFORM_SUBSCRIPTION_DESCRIPTOR: TriggerDescriptor = {
  kind: 'subscription',
  title: 'Event subscription',
  description:
    'Wakes a thread, runs scripts without an agent, or sends a notification when a catalog event matches one of the glob patterns',
  icon: 'zap',
  configFields: [
    {
      key: 'events',
      label: 'Events',
      type: 'text',
      required: true,
      placeholder: 'platform:issues:*, platform:runs:failed',
      help: 'Comma-separated event name patterns; * matches inside a namespace, domain or event segment',
      widget: { kind: 'event-patterns' },
    },
    {
      key: 'filters',
      label: 'Payload filters (JSON)',
      type: 'textarea',
      required: false,
      placeholder: '{"issue.id": "…", "change": ["status", "closed"]}',
      help: 'Optional dot-path matchers: equality, value list, or {"glob": pattern}; validated on save — malformed or double-encoded JSON is rejected, not silently skipped',
      widget: { kind: 'event-filters' },
    },
  ],
  limits: { perDay: 200, throttleSec: 1 },
};

export function platformSubscriptionDescriptor(triggerId: string): TriggerDescriptor {
  if (triggerId !== PLATFORM_SUBSCRIPTION_DESCRIPTOR.kind) {
    throw new AddonException('not_found', 404, `Trigger kind is not declared: ${triggerId}`);
  }
  return PLATFORM_SUBSCRIPTION_DESCRIPTOR;
}
