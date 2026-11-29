import type { TriggerDescriptor } from '@harnesys/sdk';

export const PLATFORM_TRIGGER_OWNER = 'platform';

export interface PlatformSubscriptionConfig {
  events: string;
  filters?: string;
}

export const PLATFORM_SUBSCRIPTION_DESCRIPTOR: TriggerDescriptor = {
  kind: 'subscription',
  title: 'Event subscription',
  description:
    'Wakes a thread or sends a notification when a catalog event matches one of the glob patterns',
  icon: 'zap',
  configFields: [
    {
      key: 'events',
      label: 'Events',
      type: 'text',
      required: true,
      placeholder: 'platform:issues:*, platform:runs:failed',
      help: 'Comma-separated event name patterns; * matches inside a namespace, domain or event segment',
    },
    {
      key: 'filters',
      label: 'Payload filters (JSON)',
      type: 'textarea',
      required: false,
      placeholder: '{"issue.id": "…", "change": ["status", "closed"]}',
      help: 'Optional dot-path matchers: equality, value list, or {"glob": pattern}; invalid JSON matches nothing',
    },
  ],
  limits: { perDay: 200, throttleSec: 1 },
};
