import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import { WorkflowArtifactService } from './workflow-artifact.service.ts';
import { WorkflowRunCoordinator } from './workflow-run-coordinator.ts';

export const WORKFLOW_RUN_TICK_INTERVAL_MS = 1_000;
export const WORKFLOW_RUN_IDLE_MAX_INTERVAL_MS = 30_000;
const ARTIFACT_SWEEP_EVERY_TICKS = 60;

/** Periodic durable sweep: admits/advances recoverable runs, expires human tasks and GCs artifacts. */
@Injectable()
export class WorkflowRunTickerService implements ModuleInitHook, ModuleDestroyHook {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private ticks = 0;
  private ticking = false;
  private delayMs = WORKFLOW_RUN_TICK_INTERVAL_MS;
  private wakeRequested = false;
  private lastTickWork = 0;
  private restoreKicker: (() => void) | null = null;
  private readonly logger: Logger;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly coordinator: WorkflowRunCoordinator,
    private readonly humanTasks: WorkflowHumanTaskService,
    private readonly artifacts: WorkflowArtifactService,
    @Inject(Logger) logger: Logger,
    private readonly kicker?: WorkflowRunKickPort,
  ) {
    this.logger = logger.child('workflow-runs-ticker');
  }

  onModuleInit(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.delayMs = WORKFLOW_RUN_TICK_INTERVAL_MS;
    this.attachKickerWake();
    void this.runScheduledTick();
  }

  onModuleDestroy(): void {
    this.running = false;
    this.wakeRequested = false;
    this.clearTimer();
    this.restoreKicker?.();
    this.restoreKicker = null;
  }

  /** Current backoff delay scheduled between periodic ticks. */
  currentIntervalMs(): number {
    return this.delayMs;
  }

  /** Resets idle backoff to the active cadence and wakes the scheduler immediately. */
  kick(): void {
    this.delayMs = WORKFLOW_RUN_TICK_INTERVAL_MS;
    if (!this.running) {
      return;
    }
    if (this.ticking) {
      this.wakeRequested = true;
      return;
    }
    this.clearTimer();
    void this.runScheduledTick();
  }

  async tick(): Promise<void> {
    if (this.ticking) {
      return;
    }
    this.ticking = true;
    let workFound = 0;
    try {
      this.ticks += 1;
      for (const org of this.orgs.list()) {
        workFound += await this.tickOrgSafely(org.orgId);
      }
      if (this.ticks % ARTIFACT_SWEEP_EVERY_TICKS === 0) {
        await this.sweepExpiredArtifacts();
      }
    } finally {
      this.lastTickWork = workFound;
      this.delayMs =
        workFound > 0 || this.wakeRequested
          ? WORKFLOW_RUN_TICK_INTERVAL_MS
          : Math.min(this.delayMs * 2, WORKFLOW_RUN_IDLE_MAX_INTERVAL_MS);
      this.ticking = false;
    }
  }

  private async tickOrgSafely(orgId: string): Promise<number> {
    try {
      const expired = await this.humanTasks.expireDue(orgId);
      const processed = await this.coordinator.tickOrg(orgId);
      return expired + processed;
    } catch (error) {
      this.logger.warn(
        { orgId, error: error instanceof Error ? error.message : String(error) },
        'workflow run tick failed',
      );
      return 0;
    }
  }

  private async sweepExpiredArtifacts(): Promise<void> {
    try {
      await this.artifacts.sweepExpired();
    } catch (error) {
      this.logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'workflow artifact sweep failed',
      );
    }
  }

  private async runScheduledTick(): Promise<void> {
    this.timer = null;
    await this.tick();
    if (!this.running) {
      return;
    }
    if (this.wakeRequested) {
      this.wakeRequested = false;
      this.delayMs = WORKFLOW_RUN_TICK_INTERVAL_MS;
      if (this.lastTickWork === 0) {
        this.scheduleNext(0);
        return;
      }
    }
    this.scheduleNext(this.delayMs);
  }

  private scheduleNext(ms: number): void {
    this.clearTimer();
    if (!this.running) {
      return;
    }
    this.timer = setTimeout(() => {
      void this.runScheduledTick();
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private attachKickerWake(): void {
    const kicker = this.kicker;
    if (kicker === undefined || this.restoreKicker !== null) {
      return;
    }
    const ownDescriptor = Object.getOwnPropertyDescriptor(kicker, 'kick');
    const original = kicker.kick.bind(kicker);
    kicker.kick = (orgId: string, runId: string): void => {
      this.kick();
      original(orgId, runId);
    };
    this.restoreKicker = () => {
      if (ownDescriptor !== undefined) {
        Object.defineProperty(kicker, 'kick', ownDescriptor);
      } else {
        Reflect.deleteProperty(kicker, 'kick');
      }
    };
  }
}
