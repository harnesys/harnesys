import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkspaceRef } from '@harnesys/contracts';
import { CreateRepositoryWorktreeUseCase } from '../../../application/source/create-repository-worktree.use-case.ts';
import { DeleteRepositoryWorktreeUseCase } from '../../../application/source/delete-repository-worktree.use-case.ts';
import { ThreadWorkspaceService } from '../../../application/threads/thread-workspace.service.ts';
import { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import type { IssueRecord } from '../../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../../domain/issue/issue-repository.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../../domain/source/repository-worktree.ts';
import {
  type ResolvedSourceLocation,
  type ResolveSourceLocationInput,
  SourceLocationPort,
} from '../../../domain/source/source-location.port.ts';
import { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import {
  type SourceRecord,
  SourceRegistryPort,
} from '../../../domain/source/source-registry.port.ts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowWorkspaceResolverAdapter } from './workflow-workspace.resolver.ts';

export const ORG_ID = 'org-workspace';
export const LOCAL_HOST_ID = 'host-local';
export const REMOTE_HOST_ID = 'host-remote';
export const SOURCE_ID = 'source-1';
export const WORKTREE_ID = 'worktree-1';
export const ISSUE_ID = 'issue-1';
export const THREAD_ID = 'thread-1';
export const NOW = '2026-01-02T03:04:05.000Z';

export function stub<T>(partial: Partial<T>): T {
  return partial as T;
}

export function sourceRecord(overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: SOURCE_ID,
    orgId: ORG_ID,
    name: 'Repo',
    description: null,
    distribution: { kind: 'host-bound', hostId: LOCAL_HOST_ID },
    uiVisibility: 'org',
    isDefault: true,
    vcs: { engine: 'git', remoteUrl: null, credRef: null, defaultBranch: 'main' },
    availability: { hostIds: [LOCAL_HOST_ID] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function issueRecord(overrides: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: ISSUE_ID,
    orgId: ORG_ID,
    boardId: 'board-1',
    title: 'Issue',
    description: '',
    statusKey: 'todo',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: SOURCE_ID,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function worktreeRow(overrides: Partial<RepositoryWorktree> = {}): RepositoryWorktree {
  return {
    id: WORKTREE_ID,
    orgId: ORG_ID,
    sourceId: SOURCE_ID,
    hostId: LOCAL_HOST_ID,
    branch: 'feature/test',
    baseCommit: null,
    path: '/tmp/worktree-1',
    pathKey: 'worktree-1',
    isPrimary: false,
    layoutVersion: 2,
    state: 'ready',
    activeRunId: null,
    operationId: 'op-1',
    issueId: ISSUE_ID,
    lastErrorCode: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function runRecord(overrides: Partial<WorkflowRunRecord> = {}): WorkflowRunRecord {
  return {
    id: 'run-1',
    orgId: ORG_ID,
    definitionId: 'wf-1',
    versionId: 'v-1',
    currentAmendmentId: null,
    origin: 'api',
    initiator: null,
    status: 'running',
    outcome: null,
    inputs: {},
    outputs: null,
    verdict: null,
    usage: { usd: 0, tokens: 0, steps: 0, agentCalls: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    parentRunId: null,
    parentStepPath: null,
    idempotencyKey: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    leaseEpoch: 0,
    stopReason: null,
    errorCode: null,
    error: null,
    waitingReason: null,
    createdAt: NOW,
    startedAt: NOW,
    settledAt: null,
    ...overrides,
    archivedAt: overrides.archivedAt ?? null,
  };
}

export interface WorkspaceResolverHarness {
  readonly resolver: WorkflowWorkspaceResolverAdapter;
  readonly home: string;
  readonly orgWorkspaceDir: string;
  readonly folderDir: string;
  readonly sourceRoot: string;
  readonly fakes: {
    machineConfig: MachineConfigPort;
    layout: HostFsLayoutPort;
    issues: IssueRepositoryPort;
    sources: SourceRegistryPort;
    materializations: SourceMaterializationPort;
    worktrees: RepositoryWorktreePort;
    sourceLocation: SourceLocationPort;
    threadWorkspace: ThreadWorkspaceService;
    createWorktree: CreateRepositoryWorktreeUseCase;
    deleteWorktree: DeleteRepositoryWorktreeUseCase;
    nodes: NodeRepository;
    threads: ThreadRepositoryPort;
    runs: WorkflowRunRepositoryPort;
  };
  cleanup(): void;
}

export function createWorkspaceResolverHarness(): WorkspaceResolverHarness {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-workspace-'));
  const orgWorkspaceDir = join(home, 'workspace');
  const folderDir = join(home, 'folder');
  const sourceRoot = join(home, 'source');
  mkdirSync(orgWorkspaceDir, { recursive: true });
  mkdirSync(folderDir, { recursive: true });
  mkdirSync(sourceRoot, { recursive: true });

  const fakes = {
    machineConfig: stub<MachineConfigPort>({
      get: () => ({ id: LOCAL_HOST_ID, name: 'Local', listen: '0.0.0.0:0', token: 't' }),
      set: () => undefined,
    }),
    layout: stub<HostFsLayoutPort>({
      ensureOrgWorkspaceSource: () => orgWorkspaceDir,
    }),
    issues: stub<IssueRepositoryPort>({
      findById: async () => undefined,
    }),
    sources: stub<SourceRegistryPort>({
      findById: async (_orgId: string, sourceId: string) =>
        sourceId === SOURCE_ID ? sourceRecord() : null,
      findDefaultSource: async () => sourceRecord(),
    }),
    materializations: stub<SourceMaterializationPort>({
      listForSource: async () => [
        {
          orgId: ORG_ID,
          sourceId: SOURCE_ID,
          hostId: LOCAL_HOST_ID,
          origin: 'managed',
          localPath: sourceRoot,
          pathKey: 'source-1',
          layoutVersion: 2,
          operationId: 'op',
          state: 'ready',
          lastError: null,
          revision: 1,
          updatedAt: NOW,
          lastConflictPaths: [],
          refreshRequired: false,
        },
      ],
      listProjectionsForSource: async () => [],
    }),
    worktrees: stub<RepositoryWorktreePort>({
      findById: async (_orgId: string, worktreeId: string) =>
        worktreeId === WORKTREE_ID ? worktreeRow() : null,
      findByOperationId: async () => null,
      listForIssue: async () => [],
      listForSource: async () => [],
    }),
    sourceLocation: stub<SourceLocationPort>({
      resolve: async (input: ResolveSourceLocationInput): Promise<ResolvedSourceLocation> => ({
        sourceId: input.sourceId,
        hostId: input.hostId,
        absoluteRoot: sourceRoot,
        pathKind: input.worktreeId === undefined ? 'source' : 'worktree',
        worktreeId: input.worktreeId ?? null,
      }),
    }),
    threadWorkspace: stub<ThreadWorkspaceService>({
      resolveRef: async (_orgId: string, ref: WorkspaceRef | null) => ref,
    }),
    createWorktree: stub<CreateRepositoryWorktreeUseCase>({
      execute: async () => {
        throw new Error('not configured');
      },
    }),
    deleteWorktree: stub<DeleteRepositoryWorktreeUseCase>({
      execute: async () => ({
        worktreeId: WORKTREE_ID,
        operationId: 'op-1',
        result: 'removed' as const,
      }),
    }),
    nodes: stub<NodeRepository>({
      findById: async (_orgId: string, nodeId: string) =>
        nodeId === REMOTE_HOST_ID
          ? {
              id: REMOTE_HOST_ID,
              name: 'Remote',
              role: 'worker',
              tokenHash: null,
              lastSeenAt: NOW,
              status: 'online',
              enrolledAt: NOW,
              diskFreeBytes: null,
              diskTotalBytes: null,
              dockerAvailable: null,
              osSandboxAvailable: null,
            }
          : null,
    }),
    threads: stub<ThreadRepositoryPort>({
      findById: async () => undefined,
    }),
    runs: stub<WorkflowRunRepositoryPort>({
      find: async () => undefined,
    }),
  };

  const resolver = new WorkflowWorkspaceResolverAdapter(
    fakes.machineConfig,
    fakes.layout,
    fakes.issues,
    fakes.sources,
    fakes.materializations,
    fakes.worktrees,
    fakes.sourceLocation,
    fakes.threadWorkspace,
    fakes.createWorktree,
    fakes.deleteWorktree,
    fakes.nodes,
    fakes.threads,
    fakes.runs,
  );
  return {
    resolver,
    home,
    orgWorkspaceDir,
    folderDir,
    sourceRoot,
    fakes,
    cleanup(): void {
      rmSync(home, { recursive: true, force: true });
    },
  };
}

export function threadRecord(workspaceRef: WorkspaceRef | null): ThreadRecord {
  return {
    id: THREAD_ID,
    orgId: ORG_ID,
    title: 'Thread',
    kind: 'direct',
    visibility: 'members',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 2 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    workspaceRef,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}
