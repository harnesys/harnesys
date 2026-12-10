import { describe, expect, test } from 'bun:test';
import type { IssuePatch } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { issueRecord, NOW } from './dispatch-issue-execution.fakes.ts';
import { persistSuppressedGuardFire } from './issue-guard-suppression.ts';

function recordingIssues(patches: IssuePatch[]): IssueRepositoryPort {
  return {
    update: async (_orgId: string, _issueId: string, patch: IssuePatch) => {
      patches.push(patch);
      return issueRecord(patch);
    },
  } as never;
}

describe('persistSuppressedGuardFire reason codes', () => {
  test('a skip-only suppression stays codeless', async () => {
    const patches: IssuePatch[] = [];
    await persistSuppressedGuardFire(recordingIssues(patches), {
      orgId: 'org-1',
      issue: issueRecord({ fireTrail: [] }),
      agentId: 'agent-1',
      statusKey: 'doing',
      reason: 'rule',
      now: NOW,
      blockedReason: null,
    });
    const entry = patches[0]?.fireTrail?.at(-1);
    expect(entry).toMatchObject({ outcome: 'suppressed' });
    expect(entry?.reasonCode).toBeUndefined();
  });

  test('a blocking suppression is coded blocked-by-guard', async () => {
    const patches: IssuePatch[] = [];
    await persistSuppressedGuardFire(recordingIssues(patches), {
      orgId: 'org-1',
      issue: issueRecord({ fireTrail: [] }),
      agentId: 'agent-1',
      statusKey: 'doing',
      reason: 'rule',
      now: NOW,
      blockedReason: 'a required label is missing',
    });
    const entry = patches[0]?.fireTrail?.at(-1);
    expect(entry?.reasonCode).toBe('blocked-by-guard');
  });
});
