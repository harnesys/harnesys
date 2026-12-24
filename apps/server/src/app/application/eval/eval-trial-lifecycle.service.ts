import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  EVAL_DEFAULT_CASE_ID,
  type EvalCaseWorkspace,
  resolveEvalCaseTurns,
} from '@harnesys/contracts';
import type { EvalArtifactManifest } from '../../domain/eval/eval-artifact.port.ts';
import { EvalArtifactCollectorPort } from '../../domain/eval/eval-artifact.port.ts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import type { EvalRunError, EvalTerminalRunStatus } from '../../domain/eval/eval-events.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import {
  resolveEffectiveSuiteCases,
  resolveEvalCaseTimeoutMs,
} from '../../domain/eval/eval-suite.ts';
import {
  type EvalWorkspaceHandle,
  EvalWorkspacePort,
} from '../../domain/eval/eval-workspace.port.ts';
import { isGradeableEvalRun } from './eval-grading.helpers.ts';
import { EvalGradingService } from './eval-grading.service.ts';
import type { EvalExperimentRunStartRequest } from './eval-snapshot.ts';

export interface FinishEvalRunLifecycleInput {
  orgId: string;
  runId: string;
  status: EvalTerminalRunStatus;
  finalText: string | null;
  error?: EvalRunError | null;
}

interface EvalRunLifecycleContext {
  orgId: string;
  benchId: string;
  runId: string;
  trialId: string | null;
  caseId: string;
  workspaceDir: string;
  initialManifest: EvalArtifactManifest;
  cleanup: () => Promise<void>;
}

function lifecycleKey(orgId: string, runId: string): string {
  return `${orgId}:${runId}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class EvalTrialLifecycleService {
  private readonly log: Logger;
  private readonly contexts = new Map<string, EvalRunLifecycleContext>();

  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly workspaces: EvalWorkspacePort,
    private readonly collector: EvalArtifactCollectorPort,
    private readonly artifactRepository: EvalArtifactRepositoryPort,
    private readonly grading: EvalGradingService,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('eval-trial-lifecycle');
  }

  async prepareRun(request: EvalExperimentRunStartRequest): Promise<EvalExperimentRunStartRequest> {
    try {
      return await this.prepareWithin(request);
    } catch (error) {
      this.warn(request.orgId, request.runId, error, 'eval trial workspace prepare failed');
      return request;
    }
  }

  async finishRun(input: FinishEvalRunLifecycleInput): Promise<void> {
    const key = lifecycleKey(input.orgId, input.runId);
    const context = this.contexts.get(key);
    if (context === undefined) {
      return;
    }
    this.contexts.delete(key);
    const artifactTrialId = context.trialId ?? input.runId;
    let collected: EvalArtifactManifest | null = null;
    try {
      try {
        collected = await this.collector.collect({
          orgId: context.orgId,
          benchId: context.benchId,
          trialId: artifactTrialId,
          runId: input.runId,
          caseId: context.caseId,
          workspaceDir: context.workspaceDir,
          initialManifest: context.initialManifest,
          finalText: input.finalText,
        });
        await this.artifactRepository.persist(
          context.orgId,
          context.benchId,
          artifactTrialId,
          input.runId,
          collected,
        );
      } catch (error) {
        this.warn(context.orgId, input.runId, error, 'eval trial artifact collection failed');
      }
      if (
        isGradeableEvalRun({
          status: input.status,
          finalText: input.finalText,
          error: input.error ?? null,
        }) &&
        context.trialId !== null
      ) {
        try {
          await this.grading.gradeTrial({
            orgId: context.orgId,
            benchId: context.benchId,
            trialId: context.trialId,
            workspaceDir: context.workspaceDir,
            initialManifest: context.initialManifest,
            ...(collected === null ? {} : { collectedManifest: collected }),
          });
        } catch (error) {
          this.warn(context.orgId, input.runId, error, 'eval trial auto grading failed');
        }
      }
    } finally {
      await this.cleanupContext(context);
    }
  }

  private async prepareWithin(
    request: EvalExperimentRunStartRequest,
  ): Promise<EvalExperimentRunStartRequest> {
    const key = lifecycleKey(request.orgId, request.runId);
    const previous = this.contexts.get(key);
    if (previous !== undefined) {
      this.contexts.delete(key);
      await this.cleanupContext(previous);
    }
    const aggregate = await this.repository.getBenchAggregate(request.orgId, request.benchId);
    if (aggregate === null) {
      return request;
    }
    const cases = resolveEffectiveSuiteCases(aggregate.bench.suite, aggregate.bench.prompt);
    const caseId = request.caseId ?? EVAL_DEFAULT_CASE_ID;
    const caseDefinition = cases.find((item) => item.id === caseId) ?? null;
    const workspace: EvalCaseWorkspace = caseDefinition?.workspace ?? { kind: 'none' };
    const trialId = request.trialId ?? request.runId;
    let handle: EvalWorkspaceHandle;
    try {
      handle = await this.workspaces.prepare({
        orgId: request.orgId,
        benchId: request.benchId,
        trialId,
        caseId,
        workspace,
      });
    } catch (error) {
      this.warn(request.orgId, request.runId, error, 'eval workspace prepare failed');
      return { ...request, caseId };
    }
    const limits = caseDefinition?.limits ?? request.limits;
    const turns = caseDefinition === null ? request.turns : resolveEvalCaseTurns(caseDefinition);
    const deadlineMs =
      aggregate.bench.deadlineAt === null ? null : Date.parse(aggregate.bench.deadlineAt);
    const remainingMs =
      deadlineMs !== null && Number.isFinite(deadlineMs) ? deadlineMs - Date.now() : null;
    const timeoutMs = resolveEvalCaseTimeoutMs(limits, remainingMs);
    this.contexts.set(key, {
      orgId: request.orgId,
      benchId: request.benchId,
      runId: request.runId,
      trialId: request.trialId ?? null,
      caseId,
      workspaceDir: handle.cwd,
      initialManifest: handle.initialManifest,
      cleanup: handle.cleanup,
    });
    return {
      ...request,
      caseId,
      workspaceDir: handle.cwd,
      timeoutMs,
      ...(turns === undefined ? {} : { turns }),
      ...(limits === undefined ? {} : { limits }),
    };
  }

  private async cleanupContext(context: EvalRunLifecycleContext): Promise<void> {
    try {
      await context.cleanup();
    } catch (error) {
      this.warn(context.orgId, context.runId, error, 'eval workspace cleanup failed');
    }
  }

  private warn(orgId: string, runId: string, error: unknown, message: string): void {
    this.log.warn({ orgId, runId, error: errorText(error) }, message);
  }
}
