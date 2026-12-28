import { describe, expect, test } from 'bun:test';
import { type EvalCriterion, EvalParticipantSchema } from '@harnesys/contracts';
import { isGradeableEvalRun } from '../../application/eval/eval-grading.helpers.ts';
import { terminalPlan } from '../../application/eval/eval-run-coordinator.helpers.ts';
import { StubEvalRepository } from '../../application/eval/eval-test.fixtures.ts';
import { EvalTrialLifecycleService } from '../../application/eval/eval-trial-lifecycle.service.ts';
import { evalTrialOutcome } from '../../domain/eval/eval-aggregate-math.ts';
import type { EvalArtifactManifest } from '../../domain/eval/eval-artifact.port.ts';
import type { EvalBenchAggregate } from '../../domain/eval/eval-bench.ts';
import { EvalWorkspacePort } from '../../domain/eval/eval-workspace.port.ts';
import {
  AGENT_ID,
  benchWithCriteria,
  CRITERIA,
  frame,
  makeGrading,
  PARTICIPANT_ID,
  RUN_ID,
  runOf,
  STAMP,
  stats,
  TEST_BENCH_ID,
  TEST_ORG_ID,
  TRIAL_ID,
} from './eval-grading.spec-fixtures.ts';

describe('budget_exceeded grading', () => {
  for (const status of ['cancelled', 'failed'] as const) {
    test(`grades ${status} budget_exceeded runs with finalText`, async () => {
      const run = runOf({
        status,
        finalText: 'closing report',
        stats: stats({ steps: 3 }),
        error: { code: 'budget_exceeded', message: 'budget exceeded' },
      });
      const { service, scores } = makeGrading({
        criteria: CRITERIA,
        run,
        events: [
          frame(1, {
            type: 'memory.snapshot',
            capturedAt: STAMP,
            facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
          }),
        ],
      });
      const result = await service.gradeTrial({
        orgId: TEST_ORG_ID,
        benchId: TEST_BENCH_ID,
        trialId: TRIAL_ID,
      });
      expect(result.graded).toBe(true);
      const byKey = new Map(scores.appended.map((score) => [score.criterionKey, score]));
      expect(byKey.get('limits')).toMatchObject({ passed: false, rationale: 'limits_exceeded' });
      expect(byKey.get('text')).toMatchObject({ passed: true, rationale: 'text_contained' });
      expect(byKey.get('memory')).toMatchObject({ passed: true, rationale: 'memory_has_match' });
      expect(evalTrialOutcome(run, { passed: true, score: 1, pending: false, criteria: [] })).toBe(
        'run_failed',
      );
    });
  }

  test('terminal budget cancellation settles with budget_exceeded error code', () => {
    expect(terminalPlan({ type: 'run.cancelled', reason: 'budget_exceeded' })).toMatchObject({
      status: 'cancelled',
      error: { code: 'budget_exceeded' },
    });
    expect(terminalPlan({ type: 'run.cancelled', reason: 'user_cancel' })).toMatchObject({
      status: 'cancelled',
      error: { code: 'cancelled_by_user' },
    });
  });

  test('skips budget_exceeded runs without finalText', async () => {
    const { service } = makeGrading({
      criteria: CRITERIA,
      run: runOf({
        status: 'cancelled',
        finalText: null,
        error: { code: 'budget_exceeded', message: 'budget exceeded' },
      }),
      events: [],
    });
    const result = await service.gradeTrial({
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      trialId: TRIAL_ID,
    });
    expect(result).toMatchObject({ graded: false, skippedReason: 'run_not_completed' });
  });

  test('duplicate guard skips budget_exceeded runs that already have auto scores', async () => {
    const { service, scores, checker } = makeGrading({
      criteria: CRITERIA,
      run: runOf({
        status: 'cancelled',
        finalText: 'closing report',
        error: { code: 'budget_exceeded', message: 'budget exceeded' },
      }),
      events: [],
    });
    scores.existing.push({
      id: 'existing-score',
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      participantId: PARTICIPANT_ID,
      trialId: TRIAL_ID,
      runId: RUN_ID,
      caseId: 'case-1',
      repeatIndex: 1,
      criterionKey: 'text',
      graderKind: 'checker',
      graderId: 'local-checker',
      graderVersion: 'checker-v1',
      passed: true,
      score: 1,
      confidence: 1,
      rationale: 'text_contained',
      evidence: null,
      provenance: null,
      createdAt: STAMP,
    });
    const result = await service.gradeTrial({
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      trialId: TRIAL_ID,
    });
    expect(result).toMatchObject({ graded: false, skippedReason: 'auto_scores_exist' });
    expect(checker.contexts).toHaveLength(0);
  });

  test('auto-grade lifecycle grades budget_exceeded runs and preserves error metadata', async () => {
    const criteria = [CRITERIA[1] as EvalCriterion];
    const bench = benchWithCriteria(criteria);
    const participant = EvalParticipantSchema.parse({
      id: PARTICIPANT_ID,
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      position: 0,
      target: { kind: 'agent', agentId: AGENT_ID },
      label: 'Agent',
      createdAt: STAMP,
    });
    const run = runOf({
      status: 'pending',
      finalText: null,
      error: null,
    });
    const aggregate: EvalBenchAggregate = {
      bench,
      participants: [participant],
      runs: [run],
      lastEventSeq: 0,
    };
    class Repository extends StubEvalRepository {
      override async getBenchAggregate(): Promise<EvalBenchAggregate> {
        return aggregate;
      }
    }
    const graded: Array<{ status: string }> = [];
    const grading = {
      gradeTrial: async () => {
        graded.push({ status: 'called' });
        return {};
      },
    };
    const workspaces = Object.assign(Object.create(EvalWorkspacePort.prototype), {
      prepare: async () => ({
        cwd: '/tmp/workspace',
        workspaceRef: null,
        initialManifest: { files: [], artifacts: [] },
        cleanup: async () => undefined,
      }),
    }) as EvalWorkspacePort;
    const collector = {
      collect: async (): Promise<EvalArtifactManifest> => ({ files: [], artifacts: [] }),
    };
    const artifacts = { persist: async (): Promise<void> => undefined };
    const logger = { child: () => logger, warn: () => undefined };
    const lifecycle = new EvalTrialLifecycleService(
      new Repository(),
      workspaces,
      collector as never,
      artifacts as never,
      grading as never,
      logger as never,
    );
    await lifecycle.prepareRun({
      orgId: TEST_ORG_ID,
      benchId: TEST_BENCH_ID,
      participantId: PARTICIPANT_ID,
      runId: RUN_ID,
      attempt: 1,
      prompt: 'Remember the city',
      principal: {
        kind: 'user',
        userId: 'user-1',
        capabilities: ['desk.write'],
        orgId: TEST_ORG_ID,
        isHostAdmin: false,
      },
      target: { kind: 'agent', agentId: AGENT_ID },
      label: 'Agent',
      benchTitle: 'Bench',
      trialId: TRIAL_ID,
      caseId: 'case-1',
    });
    await lifecycle.finishRun({
      orgId: TEST_ORG_ID,
      runId: RUN_ID,
      status: 'cancelled',
      finalText: 'closing report',
      error: { code: 'budget_exceeded', message: 'budget exceeded' },
    });
    expect(graded).toHaveLength(1);
    expect(
      isGradeableEvalRun({
        status: 'cancelled',
        finalText: 'closing report',
        error: { code: 'budget_exceeded' },
      }),
    ).toBe(true);
    expect(
      isGradeableEvalRun({
        status: 'cancelled',
        finalText: 'closing report',
        error: { code: 'cancelled_by_user' },
      }),
    ).toBe(false);
  });
});
