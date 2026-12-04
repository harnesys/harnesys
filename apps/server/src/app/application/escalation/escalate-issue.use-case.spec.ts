import { describe, expect, test } from 'bun:test';
import { harness, owner } from './escalate-issue.fixture.ts';

describe('EscalateIssueUseCase manual advance', () => {
  test('preview offers the later resolvable step when the first pending step is blocked', async () => {
    const { useCase, claims } = harness();
    const response = await useCase.execute({
      orgId: 'org-1',
      issueId: 'issue-1',
      actorAgentId: 'agent-1',
      body: { confirm: false },
    });
    expect(response.event).toBeNull();
    expect(response.preview.step?.id).toBe('step-lead');
    expect(response.preview.targets).toEqual([]);
    expect(response.preview.advance?.step.id).toBe('step-owner');
    expect(response.preview.advance?.targets.map((row) => row.id)).toEqual([owner.id]);
    expect(response.preview.advance?.skippedStepPositions).toEqual([0]);
    expect(response.preview.options).toContain('advance');
    expect(claims).toEqual([]);
  });

  test('confirm with advance skips earlier unresolved steps and fires the planned step', async () => {
    const { useCase, claims, actionSteps } = harness();
    const response = await useCase.execute({
      orgId: 'org-1',
      issueId: 'issue-1',
      actorAgentId: 'agent-1',
      body: { confirm: true, advance: true },
    });
    expect(claims).toEqual(['step-lead', 'step-owner']);
    expect(actionSteps).toEqual(['step-owner']);
    expect(response.event?.stepId).toBe('step-owner');
    expect(response.skipped).toHaveLength(1);
    expect(response.skipped[0]?.stepId).toBe('step-lead');
    expect(response.skipped[0]?.state).toBe('skipped');
    expect(response.skipped[0]?.detail?.startsWith('manual-skip:')).toBe(true);
    expect(response.skipped[0]?.detail).toContain('no owning unit');
  });

  test('confirm without advance rejects the blocked step with the advance option', async () => {
    const { useCase, claims } = harness();
    await expect(
      useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        actorAgentId: 'agent-1',
        body: { confirm: true },
      }),
    ).rejects.toMatchObject({
      errorCode: 'ESCALATION_TARGET_UNRESOLVED',
      details: {
        options: expect.arrayContaining(['advance', 'edit-policy', 'reassign']),
        advance: { step: { id: 'step-owner' } },
      },
    });
    expect(claims).toEqual([]);
  });
});
