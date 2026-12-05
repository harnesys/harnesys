import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type {
  CreateIssueWorktreeBody,
  RepositoryWorktree as PublicWorktree,
} from '@harnesys/contracts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
  IssueNotFoundException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import type { CreateRepositoryWorktreeInput } from '../source/create-repository-worktree.use-case.ts';
import { CreateRepositoryWorktreeUseCase } from '../source/create-repository-worktree.use-case.ts';
import { toPublicWorktree } from '../source/to-public-worktree.ts';
import { pickReadyHost, pickReservedWorktree } from './issue-worktree-binding.ts';

export interface CreateIssueWorktreeRequest {
  orgId: string;
  issueId: string;
  body: CreateIssueWorktreeBody;
}

export interface StartIssueWorktreeResult {
  reserved: RepositoryWorktree;
  settled: Promise<RepositoryWorktree>;
}

@Injectable()
export class CreateIssueWorktreeUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly createWorktree: CreateRepositoryWorktreeUseCase,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async execute(request: CreateIssueWorktreeRequest): Promise<PublicWorktree> {
    const { settled } = await this.start(request);
    return toPublicWorktree(await settled, null);
  }

  async start(request: CreateIssueWorktreeRequest): Promise<StartIssueWorktreeResult> {
    const { orgId, issueId, body } = request;
    const issue = await this.loadActiveIssue(orgId, issueId);
    const sourceId = await this.gitSourceId(orgId, issue);
    const existing = pickReservedWorktree(await this.worktrees.listForIssue(orgId, issueId));
    if (existing) {
      return { reserved: existing, settled: Promise.resolve(existing) };
    }
    const hostId = await pickReadyHost({
      orgId,
      sourceId,
      materializations: this.materializations,
      localHostId: this.machineConfig.get().id,
    });
    if (!hostId) {
      throw new IssueValidationException(
        `no ready host for source: ${sourceId} (prepare the source first)`,
      );
    }
    const branch = body.branch?.trim() || issue.branch?.trim();
    if (!branch) {
      throw new IssueValidationException('issue has no branch to create a worktree for');
    }
    const shared = await this.worktrees.findActiveByBranch(orgId, sourceId, hostId, branch);
    const reservedShared = shared === null ? null : pickReservedWorktree([shared]);
    if (reservedShared) {
      return { reserved: reservedShared, settled: Promise.resolve(reservedShared) };
    }
    const createBranch = body.createBranch !== false;
    const base = body.baseBranch?.trim() || undefined;
    const input: CreateRepositoryWorktreeInput = {
      orgId,
      sourceId,
      hostId,
      operationId: randomUUID(),
      branch,
      createBranch,
      ...(createBranch && base ? { from: base } : {}),
      issueId,
    };
    const reserved = await this.createWorktree.reserve(input);
    if (!reserved.reservedNow) {
      return { reserved: reserved.worktree, settled: Promise.resolve(reserved.worktree) };
    }
    return {
      reserved: reserved.worktree,
      settled: this.provisionAndReload(input, reserved.worktree),
    };
  }

  private async provisionAndReload(
    input: CreateRepositoryWorktreeInput,
    creating: RepositoryWorktree,
  ): Promise<RepositoryWorktree> {
    await this.createWorktree.provision(input, creating);
    const row = await this.worktrees.findById(input.orgId, creating.id);
    if (!row) {
      throw new IssueValidationException(`worktree missing after create: ${creating.id}`);
    }
    return row;
  }

  private async loadActiveIssue(orgId: string, issueId: string): Promise<IssueRecord> {
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      throw new IssueNotFoundException(issueId);
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(issue.boardId);
    }
    if (board.status === 'archived') {
      throw new IssueBoardArchivedException(board.id);
    }
    return issue;
  }

  private async gitSourceId(orgId: string, issue: IssueRecord): Promise<string> {
    if (!issue.sourceId) {
      throw new IssueValidationException('issue has no source');
    }
    const source = await this.sources.findById(orgId, issue.sourceId);
    if (!source || !hasGitVcs(source)) {
      throw new IssueValidationException(`git source required: ${issue.sourceId}`);
    }
    return source.id;
  }
}
