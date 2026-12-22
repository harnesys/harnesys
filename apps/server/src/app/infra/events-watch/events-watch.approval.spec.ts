import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ActingActor, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import type { ApprovalEligibilitySnapshot } from '../../domain/approval/approval-eligibility.ts';
import { publishApprovalFrame } from './events-watch.approval.ts';
import { EventsWatchHub } from './events-watch-hub.ts';

class TestLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

class EligibleActors extends ApprovalAuthorityPort {
  constructor(private readonly actorIds: readonly string[]) {
    super();
  }

  async snapshot(): Promise<ApprovalEligibilitySnapshot> {
    return {
      actors: [],
      actorById: new Map(),
      agents: new Map(),
      departments: [],
      departmentMembers: [],
      agentActorIdByAgentId: new Map(),
      userActorIdByUserId: new Map(),
      orgUpdateActorIds: new Set(),
      deskWriteActorIds: new Set(),
    };
  }

  async canDecide(): Promise<boolean> {
    return false;
  }

  canDecideWith(): boolean {
    return false;
  }

  async eligibleActorIds(): Promise<string[]> {
    return [...this.actorIds];
  }

  eligibleActorIdsWith(): string[] {
    return [...this.actorIds];
  }

  async actorOf(): Promise<ActorRecord | null> {
    return null;
  }

  async requireDecisionActor(
    _orgId: string,
    _acting: ActingActor,
    _approval: ApprovalRecord,
  ): Promise<ActorRecord> {
    throw new Error('not used');
  }
}

function approval(): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: null,
    interruptId: 'int-1',
    kind: 'tool',
    question: 'allow?',
    options: ['approve', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: 'actor-a',
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: '2026-12-03T00:00:00.000Z',
    archivedAt: null,
  };
}

describe('publishApprovalFrame', () => {
  test('publishes the approval only to the eligible actors', async () => {
    const hub = new EventsWatchHub({}, new TestLogger());
    const eligible = hub.subscribe('org-1', 'actor-a');
    const stranger = hub.subscribe('org-1', 'actor-b');
    await publishApprovalFrame({ hub, authority: new EligibleActors(['actor-a']) }, 'org-1', {
      type: 'requested',
      approval: approval(),
    });
    const eligibleFrames = eligible.drain();
    expect(eligibleFrames).toHaveLength(1);
    expect(eligibleFrames[0]?.topic).toBe('approval');
    expect(JSON.parse(eligibleFrames[0]?.data ?? '{}')).toMatchObject({
      approval: { id: 'approval-1', targetActorId: 'actor-a' },
    });
    expect(stranger.drain()).toEqual([]);
  });
});
