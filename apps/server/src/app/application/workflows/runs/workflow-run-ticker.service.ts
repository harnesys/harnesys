import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { WorkflowRunCoordinator } from './workflow-run-coordinator.ts';

export const WORKFLOW_RUN_TICK_INTERVAL_MS = 1_000;
const ARTIFACT_SWEEP_EVERY_TICKS = 60;

/** Periodic durable sweep: admits/advances recoverable runs, expires human tasks and GCs artifacts. */
@Injectable()
export class WorkflowRunTickerService implements ModuleInitHook, ModuleDestroyHook {
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticks = 0;
  private ticking = false;
  private readonly logger: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly coordinator: WorkflowRunCoordinator,
    private readonly humanTasks: WorkflowHumanTaskService,
    private readonly artifacts: WorkflowArtifactService,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-runs-ticker');
  }

  onModuleInit(): void {
    if (this.timer !== null) {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, WORKFLOW_RUN_TICK_INTERVAL_MS);
    void this.tick();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.ticking) {
      return;
    }
    this.ticking = true;
    try {
      this.ticks += 1;
      const sweepArtifacts = this.ticks % ARTIFACT_SWEEP_EVERY_TICKS === 0;
      for (const org of this.orgs.list()) {
        try {
          await this.humanTasks.expireDue(org.orgId);
          await this.coordinator.tickOrg(org.orgId);
        } catch (error) {
          this.logger.warn(
            { orgId: org.orgId, error: error instanceof Error ? error.message : String(error) },
            'workflow run tick failed',
          );
        }
      }
      if (sweepArtifacts) {
        try {
          await this.artifacts.sweepExpired();
        } catch (error) {
          this.logger.warn(
            { error: error instanceof Error ? error.message : String(error) },
            'workflow artifact sweep failed',
          );
        }
      }
    } finally {
      this.ticking = false;
    }
  }
}
