import { describe, expect, test } from 'bun:test';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { APPROVAL_TEST_ACTING, StubApprovalAuthority } from './approval-authority.fakes.ts';
import {
  MemoryApprovalEvents,
  MemoryPermissionRules,
  StubEventClaims,
  StubFileRules,
  StubMachineConfig,
  StubNodeCommands,
  StubSourceLocation,
  silentLogger,
} from './approval-fakes.ts';
import { AgentsStub, ModesStub } from './approval-registry-fakes.ts';
import { DecideApprovalUseCase } from './decide-approval.use-case.ts';
import { StubFleetHub } from './fleet-hub-fakes.ts';
import { RecordingExecutor } from './local-executor-fakes.ts';

class RowStoreStub extends ApprovalStorePort {
  readonly decided: string[] = [];

  constructor(readonly row: ApprovalRecord) {
    super();
  }

  async request(): Promise<never> {
    throw new Error('not used');
  }

  async decide(
    _orgId: string,
    input: { approvalId: string },
  ): Promise<{ winner: boolean; status: 'denied' }> {
    this.decided.push(input.approvalId);
    return { winner: true, status: 'denied' };
  }

  async list(): Promise<[]> {
    return [];
  }

  async get(): Promise<ApprovalRecord | null> {
    return this.row;
  }

  async getByRunInterrupt(): Promise<null> {
    return null;
  }

  async markRunCancelled(): Promise<[]> {
    return [];
  }

  async listResumable(): Promise<[]> {
    return [];
  }

  async markResumeApplied(): Promise<null> {
    return null;
  }

  async markResumeCancelled(): Promise<null> {
    return null;
  }

  async setArchived(): Promise<null> {
    return null;
  }
}

class LiveClaims extends EventClaimPort {
  async grant(): Promise<never> {
    throw new Error('not used');
  }
  async findByRun() {
    return {
      runId: 'run-1',
      nodeId: 'node-1',
      leaseEpoch: 1,
      leaseUntil: new Date(Date.now() + 60_000).toISOString(),
      token: 'token',
      doneAt: null,
    };
  }
  async findActiveByNode(): Promise<[]> {
    return [];
  }
  async countActiveByNode(): Promise<0> {
    return 0;
  }
  async renew(): Promise<false> {
    return false;
  }
  async markDone(): Promise<false> {
    return false;
  }
  async findExpired(): Promise<[]> {
    return [];
  }
  async releaseExpired(): Promise<0> {
    return 0;
  }
}

class RecordingCommands extends NodeCommandQueuePort {
  readonly enqueued: WorkerCommand[] = [];

  async enqueue(_orgId: string, _nodeId: string, command: WorkerCommand): Promise<void> {
    this.enqueued.push(command);
  }
  async list(): Promise<[]> {
    return [];
  }
  async claim(): Promise<null> {
    return null;
  }
  async complete(): Promise<void> {}
  async release(): Promise<void> {}
  async remove(): Promise<void> {}
  async removeByRunPlace(): Promise<void> {}
  async drain(): Promise<void> {}
}

function pendingRow(): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: 'thread-1',
    interruptId: 'int-1',
    kind: 'tool',
    question: 'run bun test?',
    options: ['approve', 'approve_once', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: 'actor-1',
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: new Date(0).toISOString(),
    archivedAt: null,
  };
}

interface Built {
  useCase: DecideApprovalUseCase;
  executor: RecordingExecutor;
}

function build(row: ApprovalRecord): Built {
  const executor = new RecordingExecutor();
  const useCase = new DecideApprovalUseCase(
    new RowStoreStub(row),
    new MemoryApprovalEvents(),
    new StubApprovalAuthority(),
    new MemoryPermissionRules(),
    executor,
    new StubEventClaims(),
    new StubNodeCommands(),
    new StubFleetHub(),
    new AgentsStub(),
    new ModesStub(),
    new StubFileRules(),
    new StubMachineConfig(),
    new StubSourceLocation(),
    silentLogger(),
  );
  return { useCase, executor };
}

function buildRemote(row: ApprovalRecord): {
  useCase: DecideApprovalUseCase;
  commands: RecordingCommands;
  hub: StubFleetHub;
} {
  const commands = new RecordingCommands();
  const hub = new StubFleetHub();
  const useCase = new DecideApprovalUseCase(
    new RowStoreStub(row),
    new MemoryApprovalEvents(),
    new StubApprovalAuthority(),
    new MemoryPermissionRules(),
    new RecordingExecutor(),
    new LiveClaims(),
    commands,
    hub,
    new AgentsStub(),
    new ModesStub(),
    new StubFileRules(),
    new StubMachineConfig(),
    new StubSourceLocation(),
    silentLogger(),
  );
  return { useCase, commands, hub };
}

describe('DecideApprovalUseCase resume', () => {
  test('a remote decision is routed to the live peer right after enqueue', async () => {
    const { useCase, commands, hub } = buildRemote(pendingRow());

    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'approve', surface: 'web' },
    });

    expect(commands.enqueued).toHaveLength(1);
    expect(hub.routed).toHaveLength(1);
    expect(hub.routed[0]?.nodeId).toBe('node-1');
    expect(hub.routed[0]?.command).toBe(commands.enqueued[0]);
    expect(commands.enqueued[0]).toMatchObject({ type: 'APPROVAL_RESUME' });
  });

  test('deny forwards the note to session.reject', async () => {
    const { useCase, executor } = build(pendingRow());
    const result = await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'deny', surface: 'web', note: 'wrong file' },
    });
    expect(result.winner).toBe(true);
    expect(executor.rejected).toEqual(['int-1']);
    expect(executor.rejectedNotes).toEqual(['wrong file']);
  });

  test('deny without a note leaves the note undefined', async () => {
    const { useCase, executor } = build(pendingRow());
    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'deny', surface: 'web' },
    });
    expect(executor.rejected).toEqual(['int-1']);
    expect(executor.rejectedNotes).toEqual([undefined]);
  });
});
