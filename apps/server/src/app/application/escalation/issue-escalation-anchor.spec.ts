import { describe, expect, test } from 'bun:test';
import type {
  IssueDependencyRecord,
  IssueDependencyType,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import { issueEscalationAnchorAt } from './issue-escalation-anchor.ts';

const ORG = 'org-1';
const ENTERED = '2026-12-03T09:00:00.000Z';
const CLOSED_LATE = '2026-12-03T10:00:00.000Z';
const CLOSED_LATER = '2026-12-03T10:30:00.000Z';

function card(id: string, patch: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id,
    orgId: ORG,
    statusKey: 'write',
    closedAt: null,
    archivedAt: null,
    statusEnteredAt: ENTERED,
    ...patch,
  } as IssueRecord;
}

function dependency(
  issueId: string,
  dependsOnIssueId: string,
  type: IssueDependencyType = 'blocks',
): IssueDependencyRecord {
  return { orgId: ORG, issueId, dependsOnIssueId, type, createdAt: ENTERED };
}

function issuesOf(cards: IssueRecord[]) {
  return {
    findById: async (_orgId: string, id: string) => cards.find((card) => card.id === id),
  };
}

describe('issueEscalationAnchorAt', () => {
  test('without blockers the anchor is the status entry time', async () => {
    const anchor = await issueEscalationAnchorAt({
      orgId: ORG,
      issue: card('issue-1'),
      dependencies: [],
      issues: issuesOf([]),
    });
    expect(anchor).toBe(ENTERED);
  });

  test('the anchor moves to the latest blocker close after the status entry', async () => {
    const anchor = await issueEscalationAnchorAt({
      orgId: ORG,
      issue: card('issue-1'),
      dependencies: [dependency('issue-1', 'blocker-1'), dependency('issue-1', 'blocker-2')],
      issues: issuesOf([
        card('blocker-1', { closedAt: CLOSED_LATE }),
        card('blocker-2', { archivedAt: CLOSED_LATER }),
      ]),
    });
    expect(anchor).toBe(CLOSED_LATER);
  });

  test('a blocker closed before the status entry and a relates link do not move the anchor', async () => {
    const anchor = await issueEscalationAnchorAt({
      orgId: ORG,
      issue: card('issue-1'),
      dependencies: [
        dependency('issue-1', 'blocker-early'),
        dependency('issue-1', 'related', 'relates'),
      ],
      issues: issuesOf([
        card('blocker-early', { closedAt: '2026-12-03T08:00:00.000Z' }),
        card('related', { closedAt: CLOSED_LATER }),
      ]),
    });
    expect(anchor).toBe(ENTERED);
  });

  test('a card without a status entry has no anchor', async () => {
    const anchor = await issueEscalationAnchorAt({
      orgId: ORG,
      issue: card('issue-1', { statusEnteredAt: null }),
      dependencies: [],
      issues: issuesOf([]),
    });
    expect(anchor).toBeNull();
  });
});
