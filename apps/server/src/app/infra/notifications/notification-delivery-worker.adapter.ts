import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { Cron } from 'croner';
import { ProcessNotificationDeliveriesUseCase } from '../../application/notifications/process-notification-deliveries.use-case.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

@Injectable()
export class NotificationDeliveryWorkerAdapter implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private sweeping = false;
  private job: Cron | null = null;

  constructor(
    private readonly processDeliveries: ProcessNotificationDeliveriesUseCase,
    private readonly orgs: OrgMachineStore,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('notification-delivery-worker');
  }

  onModuleInit(): void {
    this.job = new Cron('*/15 * * * * *', () => {
      void this.sweepAll();
    });
    this.log.info({ tick: '*/15 * * * * *' }, 'notification delivery worker armed');
  }

  onModuleDestroy(): void {
    this.job?.stop();
    this.job = null;
  }

  async sweepAll(): Promise<void> {
    if (this.sweeping) {
      return;
    }
    this.sweeping = true;
    try {
      for (const org of this.orgs.list()) {
        const orgId = org.orgId;
        const started = Date.now();
        try {
          const summary = await this.processDeliveries.execute({ orgId });
          this.log.info(
            { orgId, ...summary, durationMs: Date.now() - started },
            'notification delivery org swept',
          );
        } catch (error) {
          this.log.warn(
            {
              orgId,
              error: error instanceof Error ? error.message : String(error),
              durationMs: Date.now() - started,
            },
            'notification delivery org sweep failed',
          );
        }
      }
    } finally {
      this.sweeping = false;
    }
  }
}
