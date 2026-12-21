import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  RespondWorkflowHumanTaskBody,
  WorkflowHumanTask,
  WorkflowHumanTaskResponse,
} from '@harnesys/contracts';
import { validateJsonSchemaValue } from 'harnesys';
import type { Principal } from '../../../domain/identity/principal.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import {
  WorkflowHumanTaskNotFoundException,
  WorkflowRunConflictException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowHumanTaskRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';

@Injectable()
export class RespondWorkflowHumanTaskUseCase {
  constructor(
    private readonly tasks: WorkflowHumanTaskRepositoryPort,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly actors: WorkflowActorResolver,
    private readonly events: WorkflowEventLogService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly clock: WorkflowClockPort,
  ) {}

  async execute(input: {
    orgId: string;
    taskId: string;
    body: RespondWorkflowHumanTaskBody;
    principal?: Principal;
  }): Promise<{ task: WorkflowHumanTask }> {
    if (input.principal?.kind !== 'user') {
      throw new ForbiddenException('A user session is required to respond to workflow human tasks');
    }
    const task = await this.tasks.find(input.orgId, input.taskId);
    if (task === undefined) {
      throw new WorkflowHumanTaskNotFoundException(input.taskId);
    }
    if (task.status !== 'pending') {
      if (task.status === 'answered' && sameResponse(task.response, input.body.response)) {
        return { task: await this.enrich(input.orgId, task) };
      }
      throw new WorkflowRunConflictException(
        `workflow human task ${task.id} is already ${task.status}`,
        { taskId: task.id, status: task.status },
      );
    }
    validateResponse(task, input.body.response);
    const actorRef = await this.actors.refOfUser(input.orgId, input.principal.userId);
    const answeredAt = new Date(this.clock.nowMs()).toISOString();
    const answered = await this.tasks.answerIfPending(input.orgId, task.id, {
      status: 'answered',
      response: input.body.response,
      respondedBy: actorRef,
      answeredAt,
    });
    if (answered === undefined) {
      const latest = await this.tasks.find(input.orgId, task.id);
      if (
        latest !== undefined &&
        latest.status === 'answered' &&
        sameResponse(latest.response, input.body.response)
      ) {
        return { task: await this.enrich(input.orgId, latest) };
      }
      throw new WorkflowRunConflictException(
        `workflow human task ${task.id} was answered concurrently`,
        { taskId: task.id },
      );
    }
    const run = await this.runs.find(input.orgId, answered.runId);
    if (run !== undefined) {
      await this.events.record(
        run.id,
        'human.responded',
        {
          taskId: answered.id,
          stepId: answered.stepId,
          pathKey: answered.pathKey ?? null,
          kind: answered.kind,
          actorId: actorRef?.id ?? null,
        },
        run.orgId,
      );
      this.events.emitHuman(run, answered, 'responded');
      this.kicker.kick(input.orgId, run.id);
    }
    return { task: await this.enrich(input.orgId, answered) };
  }

  private async enrich(orgId: string, task: WorkflowHumanTaskRecord): Promise<WorkflowHumanTask> {
    const run = await this.runs.find(orgId, task.runId);
    if (run === undefined) {
      return { ...task };
    }
    return {
      ...task,
      workflowId: run.definitionId,
      ...(run.definitionName === undefined ? {} : { workflowName: run.definitionName }),
      runStatus: run.status,
    };
  }
}

function validateResponse(
  task: WorkflowHumanTaskRecord,
  response: WorkflowHumanTaskResponse,
): void {
  if (response.kind !== task.kind) {
    throw new WorkflowRunValidationException(
      `response kind "${response.kind}" does not match task kind "${task.kind}"`,
      { taskId: task.id, expectedKind: task.kind, actualKind: response.kind },
    );
  }
  if (response.kind === 'form' && task.schema !== null && task.schema !== undefined) {
    const validation = validateJsonSchemaValue(task.schema, response.values);
    if (!validation.ok) {
      throw new WorkflowRunValidationException(
        `form response does not match the task schema: ${validation.errors
          .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
          .join('; ')}`,
        { taskId: task.id, errors: validation.errors },
      );
    }
  }
  if (
    response.kind === 'question' &&
    task.payload.options !== undefined &&
    !task.payload.options.includes(response.answer)
  ) {
    throw new WorkflowRunValidationException(
      `answer must be one of: ${task.payload.options.join(', ')}`,
      { taskId: task.id, options: task.payload.options },
    );
  }
}

function sameResponse(left: unknown, right: unknown): boolean {
  try {
    return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
  } catch {
    return false;
  }
}
