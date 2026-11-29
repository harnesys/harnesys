import { Injectable, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type { AccountEventType } from '../../domain/apps/ports/account-event.port.ts';
import { AccountEventPort } from '../../domain/apps/ports/account-event.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';

const ACCOUNT_EVENT_NAMES: Record<AccountEventType, string> = {
  'app.created': 'platform:apps:created',
  'app.updated': 'platform:apps:updated',
  'app.deleted': 'platform:apps:deleted',
  'account.connected': 'platform:accounts:connected',
  'account.updated': 'platform:accounts:updated',
  'account.status_changed': 'platform:accounts:status-changed',
  'account.removed': 'platform:accounts:removed',
};

@Injectable()
export class AccountEventsBridge implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly accountEvents: AccountEventPort,
    private readonly bus: EventBusPort,
  ) {}

  onModuleInit(): void {
    this.unsubscribe = this.accountEvents.subscribeAll((event) => {
      this.bus.publish(event.orgId, ACCOUNT_EVENT_NAMES[event.type], event);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
