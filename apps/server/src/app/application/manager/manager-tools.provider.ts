import { Injectable } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { ManagerTailPort } from '../../domain/manager/manager-tail.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import { setManagerToolsDeps } from '../../infra/runtime/packs/manager-tools.holder.ts';
import type { OrgManagerDeps } from '../../infra/runtime/packs/org-manager.port.ts';
import { ExportIssuesUseCase } from '../usage/export-issues.use-case.ts';

@Injectable()
export class ManagerToolsProvider {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly usage: UsagePort,
    private readonly approvals: ApprovalStorePort,
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly tail: ManagerTailPort,
    private readonly orgSettings: OrgSettingsPort,
    private readonly exportIssues: ExportIssuesUseCase,
  ) {
    const deps: OrgManagerDeps = {
      agents: this.agents,
      threads: this.threads,
      threadMembers: this.threadMembers,
      actors: this.actors,
      usage: this.usage,
      approvals: this.approvals,
      issues: this.issues,
      boards: this.boards,
      tail: this.tail,
      orgSettings: this.orgSettings,
      exportIssues: this.exportIssues,
    };
    setManagerToolsDeps(deps);
  }
}
