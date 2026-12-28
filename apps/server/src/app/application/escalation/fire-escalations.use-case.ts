import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import {
  EscalationEventRepositoryPort,
  EscalationSubjectsPort,
} from '../../domain/escalation/escalation.port.ts';
import type {
  EscalationPolicyRecord,
  EscalationStepRecord,
  EscalationSubjectCandidate,
  EscalationUnitFilter,
} from '../../domain/escalation/escalation.ts';
import {
  ESCALATION_PROVIDER_LIMIT,
  ESCALATION_STALE_CLAIM_MS,
  escalationUnitFilterForPolicy,
  isEscalationStepDue,
  winningEscalationPolicy,
} from '../../domain/escalation/escalation-policy.ts';
import { winningEscalationStatusAgedPolicy } from '../../domain/escalation/escalation-status-aged.ts';
import type { EscalationDirectorySnapshot } from '../../domain/escalation/escalation-target-resolver.ts';
import {
  type EscalationActionResult,
  EscalationActionService,
} from './escalation-action.service.ts';
import { EscalationPolicyService } from './escalation-policy.service.ts';
import { EscalationTargetsService } from './escalation-targets.service.ts';

export interface FireEscalationsRequest {
  orgId: string;
  now?: string;
}

export interface FireEscalationsSummary {
  policies: number;
  steps: number;
  subjects: number;
  claimed: number;
  done: number;
  skipped: number;
  failed: number;
  durationMs: number;
}

@Injectable()
export class FireEscalationsUseCase {
  private readonly log: Logger;

  constructor(
    private readonly policyService: EscalationPolicyService,
    private readonly events: EscalationEventRepositoryPort,
    private readonly subjects: EscalationSubjectsPort,
    private readonly targets: EscalationTargetsService,
    private readonly actions: EscalationActionService,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('escalation-sweep');
  }

  async execute(request: FireEscalationsRequest): Promise<FireEscalationsSummary> {
    const started = Date.now();
    const now = request.now ?? new Date().toISOString();
    const policies = await this.policyService.listWithDefaults(request.orgId, now);
    const departments = await this.policyService.departmentsOf(request.orgId);
    const enabled = policies.filter((policy) => policy.enabled);
    const summary: FireEscalationsSummary = {
      policies: enabled.length,
      steps: 0,
      subjects: 0,
      claimed: 0,
      done: 0,
      skipped: 0,
      failed: 0,
      durationMs: 0,
    };
    if (enabled.length === 0) {
      summary.durationMs = Date.now() - started;
      return summary;
    }
    const snapshot = await this.targets.snapshot(request.orgId);
    for (const policy of enabled) {
      const unitFilter = unitFilterForPolicy(policy, policies, departments);
      for (const step of policy.steps) {
        summary.steps += 1;
        await this.sweepStep({
          orgId: request.orgId,
          now,
          policy,
          step,
          policies,
          departments,
          unitFilter,
          snapshot,
          summary,
        });
      }
    }
    summary.durationMs = Date.now() - started;
    return summary;
  }

  private async sweepStep(input: {
    orgId: string;
    now: string;
    policy: EscalationPolicyRecord;
    step: EscalationStepRecord;
    policies: readonly EscalationPolicyRecord[];
    departments: readonly DepartmentRecord[];
    unitFilter: EscalationUnitFilter;
    snapshot: EscalationDirectorySnapshot;
    summary: FireEscalationsSummary;
  }): Promise<void> {
    const provider = this.subjects.forEvent(input.policy.event);
    const cutoffAt = new Date(
      Date.parse(input.now) - input.step.afterMinutes * 60_000,
    ).toISOString();
    const staleBefore = new Date(Date.parse(input.now) - ESCALATION_STALE_CLAIM_MS).toISOString();
    let subjects: EscalationSubjectCandidate[];
    try {
      subjects = await provider.listDue({
        orgId: input.orgId,
        step: input.step,
        now: input.now,
        cutoffAt,
        staleBefore,
        effectiveFrom: input.policy.effectiveFrom,
        unitFilter: input.unitFilter,
        limit: ESCALATION_PROVIDER_LIMIT,
        statusKeys: input.policy.statusKeys ?? null,
        boardId: input.policy.boardId ?? null,
      });
    } catch (error) {
      input.summary.failed += 1;
      this.log.warn(
        {
          orgId: input.orgId,
          policyId: input.policy.id,
          stepId: input.step.id,
          error: errorMessage(error),
        },
        'escalation.subjects.failed',
      );
      return;
    }
    input.summary.subjects += subjects.length;
    for (const subject of subjects) {
      const winning = winningPolicyFor(input.policy, {
        policies: input.policies,
        departments: input.departments,
        subject,
      });
      if (winning?.id !== input.policy.id) {
        continue;
      }
      if (
        !isEscalationStepDue({
          step: input.step,
          anchorAt: subject.anchorAt,
          effectiveFrom: input.policy.effectiveFrom,
          now: input.now,
        })
      ) {
        continue;
      }
      await this.fireOne({ ...input, subject });
    }
  }

  private async fireOne(input: {
    orgId: string;
    now: string;
    policy: EscalationPolicyRecord;
    step: EscalationStepRecord;
    subject: EscalationSubjectCandidate;
    snapshot: EscalationDirectorySnapshot;
    summary: FireEscalationsSummary;
  }): Promise<void> {
    const claimed = await this.events.claim({
      orgId: input.orgId,
      policy: input.policy,
      step: input.step,
      subjectKind: input.subject.subjectKind,
      subjectId: input.subject.subjectId,
      anchorAt: input.subject.anchorAt,
      now: input.now,
    });
    if (claimed.outcome === 'stale-exhausted') {
      this.log.warn(
        {
          orgId: input.orgId,
          policyId: input.policy.id,
          stepId: input.step.id,
          subjectKind: input.subject.subjectKind,
          subjectId: input.subject.subjectId,
        },
        'escalation.claim.stale-exhausted',
      );
      return;
    }
    if (claimed.event === null) {
      return;
    }
    input.summary.claimed += 1;
    const started = Date.now();
    let result: EscalationActionResult;
    try {
      result = await this.actions.execute({
        orgId: input.orgId,
        policy: input.policy,
        step: input.step,
        event: claimed.event,
        subject: input.subject,
        snapshot: input.snapshot,
      });
    } catch (error) {
      result = {
        state: 'failed',
        targetActorId: null,
        detail: 'action-failed',
        lastError: errorMessage(error),
      };
    }
    const finished = await this.events.finish({
      orgId: input.orgId,
      eventId: claimed.event.id,
      claimedAt: claimed.event.claimedAt,
      state: result.state,
      targetActorId: result.targetActorId,
      detail: result.detail,
      lastError: result.lastError,
      now: input.now,
    });
    if (finished === null) {
      this.log.warn(
        { orgId: input.orgId, eventId: claimed.event.id },
        'escalation.finish.claim-lost',
      );
      return;
    }
    if (result.state === 'done') {
      input.summary.done += 1;
    } else if (result.state === 'skipped') {
      input.summary.skipped += 1;
    } else {
      input.summary.failed += 1;
    }
    this.log.info(
      {
        orgId: input.orgId,
        policyId: input.policy.id,
        policyName: input.policy.name,
        stepId: input.step.id,
        stepPosition: input.step.position,
        subjectKind: input.subject.subjectKind,
        subjectId: input.subject.subjectId,
        targetActorId: result.targetActorId,
        result: result.state,
        detail: result.detail,
        durationMs: Date.now() - started,
      },
      'escalation.event',
    );
  }
}

function unitFilterForPolicy(
  policy: EscalationPolicyRecord,
  policies: readonly EscalationPolicyRecord[],
  departments: readonly DepartmentRecord[],
): EscalationUnitFilter {
  if (policy.event === 'issue.status_aged') {
    return { kind: 'exclude', departmentIds: [] };
  }
  return escalationUnitFilterForPolicy({ policy, policies, departments });
}

function winningPolicyFor(
  policy: EscalationPolicyRecord,
  input: {
    policies: readonly EscalationPolicyRecord[];
    departments: readonly DepartmentRecord[];
    subject: EscalationSubjectCandidate;
  },
): EscalationPolicyRecord | null {
  if (policy.event === 'issue.status_aged') {
    const statusKey = input.subject.statusKey;
    if (statusKey === undefined || statusKey === null) {
      return null;
    }
    return winningEscalationStatusAgedPolicy({
      policies: input.policies,
      statusKey,
      boardId: input.subject.boardId ?? null,
      owningDepartmentId: input.subject.owningDepartmentId,
      departments: input.departments,
    });
  }
  return winningEscalationPolicy({
    policies: input.policies,
    event: policy.event,
    owningDepartmentId: input.subject.owningDepartmentId,
    departments: input.departments,
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
