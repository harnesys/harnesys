import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { CreateApprovalBody } from '@harnesys/contracts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { ApprovalRequestOutcome } from './approval-request.service.ts';
import { RequestApprovalUseCase } from './request-approval.use-case.ts';

const ORG_ID = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

const BODY: CreateApprovalBody = {
  runId: '11111111-1111-4111-8111-111111111111',
  agentId: '22222222-2222-4222-8222-222222222222',
  interruptId: 'int-1',
  kind: 'tool',
  question: 'allow?',
  options: ['approve', 'deny'],
};

function principal(capabilities: string[], orgId = ORG_ID): Principal {
  return { kind: 'user', userId: 'user-1', orgId, capabilities, isHostAdmin: false };
}

function approval(): ApprovalRecord {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    runId: BODY.runId,
    agentId: BODY.agentId,
    threadId: null,
    interruptId: BODY.interruptId,
    kind: 'tool',
    question: BODY.question,
    options: BODY.options,
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: null,
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: NOW,
    archivedAt: null,
  };
}

class RecordingRequests {
  calls = 0;

  async request(): Promise<ApprovalRequestOutcome> {
    this.calls += 1;
    return { approval: approval(), created: true };
  }
}

function useCase(): { useCase: RequestApprovalUseCase; requests: RecordingRequests } {
  const requests = new RecordingRequests();
  const actors = { listAll: async () => [] };
  return {
    useCase: new RequestApprovalUseCase(requests as never, actors as never),
    requests,
  };
}

describe('RequestApprovalUseCase', () => {
  test('a viewer cannot create an approval', async () => {
    const { useCase: request, requests } = useCase();
    await expect(
      request.execute({ orgId: ORG_ID, body: BODY, principal: principal(['desk.read']) }),
    ).rejects.toThrow(ForbiddenException);
    expect(requests.calls).toBe(0);
  });

  test('a desk.write holder from another org cannot create an approval', async () => {
    const { useCase: request, requests } = useCase();
    await expect(
      request.execute({
        orgId: ORG_ID,
        body: BODY,
        principal: principal(['desk.write'], 'org-2'),
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(requests.calls).toBe(0);
  });

  test('a desk.write holder in the org creates the approval', async () => {
    const { useCase: request, requests } = useCase();
    const result = await request.execute({
      orgId: ORG_ID,
      body: BODY,
      principal: principal(['desk.write']),
    });
    expect(result.id).toBe(approval().id);
    expect(requests.calls).toBe(1);
  });
});
