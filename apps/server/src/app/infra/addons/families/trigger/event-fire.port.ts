import type { FireTriggerInput } from '../../../../application/addons/triggers/fire-trigger.use-case.ts';

export abstract class EventSubscriptionFirePort {
  abstract fire(input: FireTriggerInput): Promise<unknown>;
}
