import { describe, expect, test } from 'bun:test';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type {
  ModePresetInsert,
  ModePresetPatch,
  ModePresetRecord,
} from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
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
import { DecideApprovalUseCase } from './decide-approval.use-case.ts';
import { StubFleetHub } from './fleet-hub-fakes.ts';
import { RecordingExecutor } from './local-executor-fakes.ts';

function fileApprovalRow(): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: 'thread-1',
    interruptId: 'int-1',
    kind: 'file_access',
    question: 'allow tool:write_file?',
    options: ['approve', 'approve_once', 'block_path'],
    context: {
      source: 'permission',
      ops: ['tool:write_file'],
      file: {
        host: 'host-1',
        canonicalPath: '/w/keep.ts',
        requestedPath: 'keep.ts',
        action: 'edit',
        runtime: 'host',
      },
    },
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

class StoreStub extends ApprovalStorePort {
  row: ApprovalRecord | null = fileApprovalRow();
  readonly decisions: string[] = [];
  async request(): Promise<{ id: string; created: boolean }> {
    throw new Error('not used');
  }
  async decide(
    _orgId: string,
    input: { approvalId: string; decision: string },
  ): Promise<{ winner: boolean; status: 'approved' }> {
    this.decisions.push(input.decision);
    return { winner: true, status: 'approved' };
  }
  async list(): Promise<ApprovalRecord[]> {
    return [];
  }
  async get(): Promise<ApprovalRecord | null> {
    return this.row;
  }
  async getByRunInterrupt(): Promise<ApprovalRecord | null> {
    return null;
  }
  async markRunCancelled(): Promise<ApprovalRecord[]> {
    return [];
  }
  async listResumable(): Promise<ApprovalRecord[]> {
    return [];
  }
  async markResumeApplied(): Promise<ApprovalRecord | null> {
    return null;
  }
  async markResumeCancelled(): Promise<ApprovalRecord | null> {
    return null;
  }

  async setArchived(): Promise<null> {
    return null;
  }
}

class AgentsStub extends AgentRegistryPort {
  async list(): Promise<AgentRecord[]> {
    return [];
  }
  async findById(): Promise<AgentRecord | undefined> {
    return undefined;
  }
  async findByName(): Promise<AgentRecord | undefined> {
    return undefined;
  }
  async insert(_rec: AgentRecord): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async update(_orgId: string, _id: string, _patch: AgentPatch): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}

class ModesStub extends ModePresetRegistryPort {
  async list(): Promise<ModePresetRecord[]> {
    return [];
  }
  async findById(): Promise<ModePresetRecord | undefined> {
    return undefined;
  }
  async insert(_rec: ModePresetInsert): Promise<ModePresetRecord> {
    throw new Error('not used');
  }
  async update(_orgId: string, _id: string, _patch: ModePresetPatch): Promise<ModePresetRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
  async ensureSeeded(): Promise<void> {}
}

describe('DecideApprovalUseCase file access', () => {
  test('command rules stay out of file rules and block_path denies with a file rule', async () => {
    const store = new StoreStub();
    const fileRules = new StubFileRules();
    const executor = new RecordingExecutor();
    const useCase = new DecideApprovalUseCase(
      store,
      new MemoryApprovalEvents(),
      new StubApprovalAuthority(),
      new MemoryPermissionRules(),
      executor,
      new StubEventClaims(),
      new StubNodeCommands(),
      new StubFleetHub(),
      new AgentsStub(),
      new ModesStub(),
      fileRules,
      new StubMachineConfig(),
      new StubSourceLocation(),
      silentLogger(),
    );

    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: {
        decision: 'approve',
        surface: 'web',
        rule: { kind: 'exact', pattern: 'git status', target: 'agent' },
      },
    });
    expect(fileRules.inserted).toHaveLength(0);

    await useCase.execute({
      orgId: 'org-1',
      approvalId: 'approval-1',
      acting: APPROVAL_TEST_ACTING,
      body: { decision: 'block_path', surface: 'web' },
    });
    expect(store.decisions).toEqual(['approve', 'block_path']);
    expect(fileRules.inserted).toEqual([
      {
        orgId: 'org-1',
        agentId: 'agent-1',
        hostId: 'host-1',
        pathPattern: '/w/keep.ts',
        action: 'edit',
        effect: 'deny',
      },
    ]);
    expect(executor.rejected).toEqual(['int-1']);
    expect(executor.responded).toEqual(['int-1']);
  });
});
