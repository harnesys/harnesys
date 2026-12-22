import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { Cron } from 'croner';
import {
  computeArchiveCutoff,
  isArchiveCleanupDue,
} from '../../application/archive/archive-retention.ts';
import { PurgeArchivedUseCase } from '../../application/archive/purge-archived.use-case.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

const WORKER_TICK = '0 * * * * *';

@Injectable()
export class ArchiveRetentionWorker implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private sweeping = false;
  private job: Cron | null = null;

  constructor(
    private readonly settings: OrgSettingsPort,
    private readonly orgs: OrgMachineStore,
    private readonly purge: PurgeArchivedUseCase,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('archive-retention-worker');
  }

  onModuleInit(): void {
    this.job = new Cron(WORKER_TICK, () => {
      void this.sweepAll();
    });
    this.log.info({ tick: WORKER_TICK }, 'archive retention worker armed');
  }

  onModuleDestroy(): void {
    this.job?.stop();
    this.job = null;
  }

  async sweepAll(now: Date = new Date()): Promise<void> {
    if (this.sweeping) {
      return;
    }
    this.sweeping = true;
    try {
      for (const org of this.orgs.list()) {
        const orgId = org.orgId;
        const started = Date.now();
        try {
          const settings = await this.settings.load(orgId);
          const retention = settings.archiveRetention;
          if (!retention.enabled) {
            continue;
          }
          if (!isArchiveCleanupDue(retention.schedule, settings.timezone, now)) {
            continue;
          }
          const cutoff = computeArchiveCutoff(now, retention.retentionDays);
          const result = await this.purge.execute({
            orgId,
            cutoff,
            excludedKinds: retention.excludedKinds,
          });
          this.log.info(
            {
              orgId,
              cutoff,
              ...result.deleted,
              total: result.total,
              durationMs: Date.now() - started,
            },
            'archive retention org purged',
          );
        } catch (error) {
          this.log.warn(
            {
              orgId,
              error: error instanceof Error ? error.message : String(error),
              durationMs: Date.now() - started,
            },
            'archive retention org purge failed',
          );
        }
      }
    } finally {
      this.sweeping = false;
    }
  }
}
