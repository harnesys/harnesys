import { Inject, Injectable, Logger } from '@harnesys/brix';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { TriggerScriptJobService } from './trigger-script-job.service.ts';

/** Rows older than this process are the only ones a restart can orphan. */
const PROCESS_STARTED_AT = new Date(Date.now() - process.uptime() * 1000).toISOString();

/** A detached script job cannot survive a process restart, so its run row is settled on boot. */
@Injectable()
export class TriggerScriptJobRecoveryService {
  private readonly logger: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly scripts: TriggerScriptJobService,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addon-trigger-script-recovery');
  }

  onModuleInit(): void {
    void this.recover();
  }

  private async recover(): Promise<void> {
    for (const org of this.orgs.list()) {
      try {
        await this.scripts.interruptRunning(
          org.orgId,
          new Date().toISOString(),
          PROCESS_STARTED_AT,
        );
      } catch (error) {
        this.logger.warn(
          { orgId: org.orgId, error: error instanceof Error ? error.message : String(error) },
          'trigger script job recovery failed',
        );
      }
    }
  }
}
