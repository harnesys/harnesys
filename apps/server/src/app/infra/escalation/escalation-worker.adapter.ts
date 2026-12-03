import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { Cron } from 'croner';
import { FireEscalationsUseCase } from '../../application/escalation/fire-escalations.use-case.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

@Injectable()
export class EscalationWorkerAdapter implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private sweeping = false;
  private job: Cron | null = null;

  constructor(
    private readonly fire: FireEscalationsUseCase,
    private readonly orgs: OrgMachineStore,
    logger: Logger,
  ) {
    this.log = logger.child('escalation-worker');
  }

  onModuleInit(): void {
    this.job = new Cron('*/30 * * * * *', () => {
      void this.sweepAll();
    });
    this.log.info({ tick: '*/30 * * * * *' }, 'escalation worker armed');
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
      await sweepEscalationOrgs({
        orgIds: this.orgs.list().map((org) => org.orgId),
        sweep: async (orgId) => {
          const started = Date.now();
          const summary = await this.fire.execute({ orgId });
          this.log.info(
            {
              orgId,
              policies: summary.policies,
              steps: summary.steps,
              subjects: summary.subjects,
              claimed: summary.claimed,
              done: summary.done,
              skipped: summary.skipped,
              failed: summary.failed,
              durationMs: Date.now() - started,
            },
            'escalation.org.swept',
          );
        },
        onError: (orgId, error, durationMs) => {
          this.log.warn(
            {
              orgId,
              error: error instanceof Error ? error.message : String(error),
              durationMs,
            },
            'escalation.org.failed',
          );
        },
      });
    } finally {
      this.sweeping = false;
    }
  }
}

export async function sweepEscalationOrgs(input: {
  orgIds: readonly string[];
  sweep: (orgId: string) => Promise<void>;
  onError: (orgId: string, error: unknown, durationMs: number) => void;
}): Promise<void> {
  for (const orgId of input.orgIds) {
    const started = Date.now();
    try {
      await input.sweep(orgId);
    } catch (error) {
      input.onError(orgId, error, Date.now() - started);
    }
  }
}
