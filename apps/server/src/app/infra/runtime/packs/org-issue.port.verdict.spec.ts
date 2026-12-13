import { describe, expect, test } from 'bun:test';
import type { IssueVerdictResult } from '@harnesys/contracts';
import type { IssueVerdictInput } from 'harnesys';
import type { RecordIssueVerdictRequest } from '../../../application/issues/record-issue-verdict.use-case.ts';
import { OrgIssuePort } from './org-issue.port.ts';

const ORG = 'org-1';
const ISSUE = '11111111-1111-4111-8111-111111111111';
const RUN = '22222222-2222-4222-8222-222222222222';
const AGENT = 'agent-1';
const NOW = '2026-12-13T00:00:00.000Z';

const SCOPE = {
  orgId: ORG,
  agentId: AGENT,
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const RESULT: IssueVerdictResult = {
  issueId: ISSUE,
  runId: RUN,
  verdict: 'approved',
  recordedAt: NOW,
  notePosted: true,
  commentId: 'comment-1',
};

function harness() {
  const requests: RecordIssueVerdictRequest[] = [];
  const port = new OrgIssuePort({
    recordIssueVerdict: {
      execute: async (request: RecordIssueVerdictRequest) => {
        requests.push(request);
        return RESULT;
      },
    },
  } as never);
  return { port, requests };
}

describe('OrgIssuePort.recordVerdict', () => {
  test('forwards the tool run id, the caller agent and the verdict body to the use case', async () => {
    const { port, requests } = harness();
    const input: IssueVerdictInput = { runId: RUN, verdict: 'approved', note: 'looks good' };

    const result = await port.recordVerdict(SCOPE, ISSUE, input);

    expect(result).toEqual(RESULT);
    expect(requests).toEqual([
      {
        orgId: ORG,
        issueId: ISSUE,
        runId: RUN,
        actorAgentId: AGENT,
        body: { issueId: ISSUE, verdict: 'approved', note: 'looks good' },
      },
    ]);
  });

  test('omits an absent note from the verdict body', async () => {
    const { port, requests } = harness();
    await port.recordVerdict(SCOPE, ISSUE, { runId: RUN, verdict: 'won' });
    expect(requests[0]?.body).toEqual({ issueId: ISSUE, verdict: 'won' });
  });
});
