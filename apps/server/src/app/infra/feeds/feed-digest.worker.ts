import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { Cron } from 'croner';
import {
  FeedDailyDigestService,
  feedDigestLocalDate,
  isFeedDigestDue,
} from '../../application/feeds/feed-daily-digest.service.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

const WORKER_TICK = '*/5 * * * *';

@Injectable()
export class FeedDigestWorkerAdapter implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private sweeping = false;
  private job: Cron | null = null;
  private readonly lastLocalDate = new Map<string, string>();

  constructor(
    private readonly settings: OrgSettingsPort,
    private readonly orgs: OrgMachineStore,
    private readonly digest: FeedDailyDigestService,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('feed-digest-worker');
  }

  onModuleInit(): void {
    this.job = new Cron(WORKER_TICK, () => {
      void this.sweepAll();
    });
    this.log.info({ tick: WORKER_TICK }, 'feed digest worker armed');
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
          const timeZone = settings.timezone;
          if (!isFeedDigestDue(timeZone, now)) {
            continue;
          }
          const localDate = feedDigestLocalDate(timeZone, now);
          if (this.lastLocalDate.get(orgId) === localDate) {
            continue;
          }
          const result = await this.digest.ensureDailyDigest({ orgId, now });
          this.lastLocalDate.set(orgId, localDate);
          this.log.info(
            {
              orgId,
              localDate,
              created: result.created,
              entryId: result.entryId,
              durationMs: Date.now() - started,
            },
            'feed digest ensured',
          );
        } catch (error) {
          this.log.warn(
            {
              orgId,
              error: error instanceof Error ? error.message : String(error),
              durationMs: Date.now() - started,
            },
            'feed digest org sweep failed',
          );
        }
      }
    } finally {
      this.sweeping = false;
    }
  }
}
