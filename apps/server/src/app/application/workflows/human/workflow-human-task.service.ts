import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { HumanNode } from '@harnesys/contracts';
import { renderTemplate, type WorkflowExpressionContext } from 'harnesys';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type {
  WorkflowHumanTaskRecord,
  WorkflowRunRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowNotificationService } from '../notifications/workflow-notification.service.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';

@Injectable()
export class WorkflowHumanTaskService {
  private readonly logger: Logger;

  constructor(
    private readonly tasks: WorkflowHumanTaskRepositoryPort,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly events: WorkflowEventLogService,
    private readonly notifications: WorkflowNotificationService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly clock: WorkflowClockPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-human-tasks');
  }

  async createForStep(input: {
    run: WorkflowRunRecord;
    step: WorkflowStepRecord;
    node: HumanNode;
    expressionContext?: WorkflowExpressionContext;
  }): Promise<WorkflowHumanTaskRecord> {
    const nowMs = this.clock.nowMs();
    const nowIso = new Date(nowMs).toISOString();
    const deadlineAt =
      input.node.timeoutMs === undefined
        ? null
        : new Date(nowMs + input.node.timeoutMs).toISOString();
    const context = input.expressionContext;
    const title =
      context === undefined ? input.node.title : renderTemplate(input.node.title, context);
    const prompt =
      context === undefined || input.node.prompt === undefined
        ? input.node.prompt
        : renderTemplate(input.node.prompt, context);
    const options =
      context === undefined || input.node.options === undefined
        ? input.node.options
        : input.node.options.map((option) => renderTemplate(option, context));
    const task: WorkflowHumanTaskRecord = {
      id: this.clock.newId(),
      orgId: input.run.orgId,
      runId: input.run.id,
      stepId: input.step.id,
      pathKey: input.step.pathKey,
      kind: input.node.kind,
      ...(input.node.schema === undefined ? {} : { schema: input.node.schema }),
      payload: {
        title,
        ...(prompt === undefined ? {} : { prompt }),
        ...(options === undefined ? {} : { options }),
        allowAttachments: input.node.allowAttachments,
      },
      ...(input.node.assignee === undefined ? {} : { assignee: input.node.assignee }),
      status: 'pending',
      response: null,
      respondedBy: null,
      deadlineAt,
      createdAt: nowIso,
      answeredAt: null,
    };
    const stored = await this.tasks.insert(task);
    await this.events.record(
      input.run.id,
      'human.requested',
      {
        taskId: stored.id,
        stepId: stored.stepId,
        pathKey: stored.pathKey,
        kind: stored.kind,
        deadlineAt: stored.deadlineAt ?? null,
      },
      input.run.orgId,
    );
    this.events.emitHuman(input.run, stored, 'requested');
    try {
      await this.notifications.notifyHumanTask({ run: input.run, task: stored });
    } catch (error) {
      this.logger.warn(
        {
          orgId: input.run.orgId,
          taskId: stored.id,
          error: error instanceof Error ? error.message : String(error),
        },
        'workflow human task notification failed',
      );
    }
    return stored;
  }

  async expireDue(orgId: string): Promise<number> {
    const nowIso = new Date(this.clock.nowMs()).toISOString();
    const due = await this.tasks.listPendingWithDeadline(orgId, nowIso);
    let expired = 0;
    for (const task of due) {
      const updated = await this.tasks.update(orgId, task.id, {
        status: 'expired',
        answeredAt: null,
      });
      if (updated === undefined) {
        continue;
      }
      expired += 1;
      const run = await this.runs.find(orgId, task.runId);
      if (run !== undefined) {
        await this.events.record(
          run.id,
          'human.expired',
          {
            taskId: task.id,
            pathKey: task.pathKey ?? null,
          },
          run.orgId,
        );
        this.events.emitHuman(run, updated, 'expired');
        this.kicker.kick(orgId, run.id);
      }
    }
    return expired;
  }
}
