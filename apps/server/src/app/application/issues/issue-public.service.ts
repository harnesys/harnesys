import { Injectable } from '@harnesys/brix';
import type { IssueDispatchState, IssuePublic } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { IssueDispatchReader } from './issue-dispatch-reader.ts';
import { toIssuePublic } from './issue-mappers.ts';

interface IssuePublicMapperDeps {
  worktrees: RepositoryWorktreePort;
  layout: HostFsLayoutPort;
  hostId: string;
  dispatch: (issue: IssueRecord) => Promise<IssueDispatchState>;
}

@Injectable()
export class IssuePublicService {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly dispatch: IssueDispatchReader,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly layout: HostFsLayoutPort,
  ) {}

  async one(orgId: string, issue: IssueRecord): Promise<IssuePublic> {
    const board = await this.boards.findById(orgId, issue.boardId);
    const states = await this.dispatch.statesFor(
      orgId,
      [issue],
      board === undefined ? new Map() : new Map([[board.id, board]]),
    );
    return await toIssuePublic(issue, this.deps(states));
  }

  async many(
    orgId: string,
    issues: readonly IssueRecord[],
    boards: ReadonlyMap<string, IssueBoardRecord>,
  ): Promise<IssuePublic[]> {
    const states = await this.dispatch.statesFor(orgId, issues, boards);
    return await Promise.all(issues.map((issue) => toIssuePublic(issue, this.deps(states))));
  }

  private deps(states: Map<string, IssueDispatchState>): IssuePublicMapperDeps {
    return {
      worktrees: this.worktrees,
      layout: this.layout,
      hostId: this.machineConfig.get().id,
      dispatch: async (issue) => states.get(issue.id) ?? { kind: 'none' },
    };
  }
}
