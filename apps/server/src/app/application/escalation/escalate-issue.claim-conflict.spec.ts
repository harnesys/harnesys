import { describe, expect, test } from 'bun:test';
import {
  eventRecord,
  harness,
  policy,
  singleStepPolicy,
  step,
  stepOf,
} from './escalate-issue.fixture.ts';

describe('EscalateIssueUseCase in-flight escalation steps', () => {
  test('an in-flight first pending step blocks advance instead of firing a later step', async () => {
    const { useCase, claims, actionSteps } = harness({
      events: [eventRecord(stepOf(policy, 'step-lead'), 'claimed')],
    });
    await expect(
      useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        actorAgentId: 'agent-1',
        body: { confirm: true, advance: true },
      }),
    ).rejects.toMatchObject({
      errorCode: 'ESCALATION_STEP_IN_FLIGHT',
      details: {
        stepId: 'step-lead',
        options: expect.arrayContaining(['retry', 'reassign']),
      },
    });
    expect(claims).toEqual([]);
    expect(actionSteps).toEqual([]);
  });

  test('advance does not skip past an in-flight later step', async () => {
    const { useCase, claims, actionSteps } = harness({
      events: [eventRecord(stepOf(policy, 'step-owner'), 'claimed')],
    });
    await expect(
      useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        actorAgentId: 'agent-1',
        body: { confirm: true, advance: true },
      }),
    ).rejects.toMatchObject({
      errorCode: 'ESCALATION_STEP_IN_FLIGHT',
      details: { stepId: 'step-owner' },
    });
    expect(claims).toEqual([]);
    expect(actionSteps).toEqual([]);
  });

  test('terminal skipped, done or failed steps allow the next step to fire', async () => {
    for (const state of ['skipped', 'done', 'failed'] as const) {
      const { useCase, claims, actionSteps } = harness({
        events: [eventRecord(stepOf(policy, 'step-lead'), state)],
      });
      const response = await useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        actorAgentId: 'agent-1',
        body: { confirm: true },
      });
      expect(response.event?.stepId).toBe('step-owner');
      expect(claims).toEqual(['step-owner']);
      expect(actionSteps).toEqual(['step-owner']);
    }
  });

  test('a lost skipped-step claim returns a conflict and fires nothing', async () => {
    const { useCase, claims, actionSteps } = harness({
      lostClaimStates: { 'step-lead': 'claimed' },
    });
    await expect(
      useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        actorAgentId: 'agent-1',
        body: { confirm: true, advance: true },
      }),
    ).rejects.toMatchObject({
      errorCode: 'ESCALATION_STEP_IN_FLIGHT',
      details: { stepId: 'step-lead' },
    });
    expect(claims).toEqual(['step-lead']);
    expect(actionSteps).toEqual([]);
  });

  test('a lost skipped-step claim that finished terminal re-plans and fires', async () => {
    const { useCase, claims, actionSteps } = harness({
      lostClaimStates: { 'step-lead': 'skipped' },
    });
    const response = await useCase.execute({
      orgId: 'org-1',
      issueId: 'issue-1',
      actorAgentId: 'agent-1',
      body: { confirm: true, advance: true },
    });
    expect(claims).toEqual(['step-lead', 'step-owner']);
    expect(actionSteps).toEqual(['step-owner']);
    expect(response.event?.stepId).toBe('step-owner');
    expect(response.skipped).toEqual([]);
  });

  test('skipped steps recorded before a terminal lost claim stay in the result', async () => {
    const activePolicy = {
      ...policy,
      steps: [
        step('step-lead', 0, { kind: 'subject-lead' }),
        step('step-deputy', 1, { kind: 'subject-lead' }),
        step('step-owner', 2, { kind: 'org-role', role: 'owner' }),
      ],
    };
    const { useCase, claims, actionSteps } = harness({
      activePolicy,
      lostClaimStates: { 'step-deputy': 'skipped' },
    });
    const response = await useCase.execute({
      orgId: 'org-1',
      issueId: 'issue-1',
      actorAgentId: 'agent-1',
      body: { confirm: true, advance: true },
    });
    expect(claims).toEqual(['step-lead', 'step-deputy', 'step-owner']);
    expect(actionSteps).toEqual(['step-owner']);
    expect(response.event?.stepId).toBe('step-owner');
    expect(response.skipped.map((row) => row.stepId)).toEqual(['step-lead']);
  });

  test('a lost planned-step claim reports a retryable conflict instead of advancing', async () => {
    const { useCase, claims, actionSteps } = harness({
      activePolicy: singleStepPolicy,
      lostClaimStates: { 'step-owner': 'claimed' },
    });
    await expect(
      useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        actorAgentId: 'agent-1',
        body: { confirm: true },
      }),
    ).rejects.toMatchObject({
      errorCode: 'ESCALATION_STEP_IN_FLIGHT',
      details: { stepId: 'step-owner' },
    });
    expect(claims).toEqual(['step-owner']);
    expect(actionSteps).toEqual([]);
  });
});
