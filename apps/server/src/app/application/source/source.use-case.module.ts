import { Module } from '@harnesys/brix';
import { AttachGitUseCase } from './attach-git.use-case.ts';
import { AttachLocalFolderUseCase } from './attach-local-folder.use-case.ts';
import { AttachSshSourceUseCase } from './attach-ssh-source.use-case.ts';
import { BrowseHostDirsUseCase } from './browse-host-dirs.use-case.ts';
import { CommitGitUseCase } from './commit-git.use-case.ts';
import { CompareGitRefsUseCase } from './compare-git-refs.use-case.ts';
import { CreateGitBranchUseCase } from './create-git-branch.use-case.ts';
import { CreateHostDirUseCase } from './create-host-dir.use-case.ts';
import { CreateRepositoryWorktreeUseCase } from './create-repository-worktree.use-case.ts';
import { DeleteGitBranchUseCase } from './delete-git-branch.use-case.ts';
import { DeleteGitHookUseCase } from './delete-git-hook.use-case.ts';
import { DeleteGitTagUseCase } from './delete-git-tag.use-case.ts';
import { DeleteRemoteBranchUseCase } from './delete-remote-branch.use-case.ts';
import { DeleteRepositoryWorktreeUseCase } from './delete-repository-worktree.use-case.ts';
import { DetachSourceUseCase } from './detach-source.use-case.ts';
import { DiscardGitUseCase } from './discard-git.use-case.ts';
import { EnsureWorkspaceUseCase } from './ensure-workspace.use-case.ts';
import { FetchGitUseCase } from './fetch-git.use-case.ts';
import { GenerateCommitMessageUseCase } from './generate-commit-message.use-case.ts';
import { GetGitDiffUseCase } from './get-git-diff.use-case.ts';
import { GetGitFileStatusUseCase } from './get-git-file-status.use-case.ts';
import { GetGitHeadMessageUseCase } from './get-git-head-message.use-case.ts';
import { GetGitHookUseCase } from './get-git-hook.use-case.ts';
import { GetGitHooksUseCase } from './get-git-hooks.use-case.ts';
import { GetGitLogUseCase } from './get-git-log.use-case.ts';
import { GetGitMachineInfoUseCase } from './get-git-machine-info.use-case.ts';
import { GetGitShowUseCase } from './get-git-show.use-case.ts';
import { GetGitSourceSummaryUseCase } from './get-git-source-summary.use-case.ts';
import { GetGitStatusUseCase } from './get-git-status.use-case.ts';
import { GetOrgGitFileStatusUseCase } from './get-org-git-file-status.use-case.ts';
import { GetOrgGitSummaryUseCase } from './get-org-git-summary.use-case.ts';
import { GetSourceUseCase } from './get-source.use-case.ts';
import { GetSourceHostStatusUseCase } from './get-source-host-status.use-case.ts';
import { GetSourceLocationUseCase } from './get-source-location.use-case.ts';
import { GitCredentialUseCase } from './git-credential.use-case.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { InitGitUseCase } from './init-git.use-case.ts';
import { ListGitBranchesUseCase } from './list-git-branches.use-case.ts';
import { ListRepositoryWorktreesUseCase } from './list-repository-worktrees.use-case.ts';
import { ListSourcesUseCase } from './list-sources.use-case.ts';
import { MergeGitBranchUseCase } from './merge-git-branch.use-case.ts';
import { PrepareGitSourceUseCase } from './prepare-git-source.use-case.ts';
import { PreviewRepositoryWorktreeUseCase } from './preview-repository-worktree.use-case.ts';
import { PullGitUseCase } from './pull-git.use-case.ts';
import { PushGitUseCase } from './push-git.use-case.ts';
import { PutGitHookUseCase } from './put-git-hook.use-case.ts';
import { RebaseGitBranchUseCase } from './rebase-git-branch.use-case.ts';
import { RecoverSourceOperationUseCase } from './recover-source-operation.use-case.ts';
import { RefreshAllSourceVcsUseCase } from './refresh-all-source-vcs.use-case.ts';
import { RefreshGitFileStatusUseCase } from './refresh-git-file-status.use-case.ts';
import { RefreshGitSourceUseCase } from './refresh-git-source.use-case.ts';
import { RefreshSourceVcsUseCase } from './refresh-source-vcs.use-case.ts';
import { RelocateSourceUseCase } from './relocate-source.use-case.ts';
import { RenameGitBranchUseCase } from './rename-git-branch.use-case.ts';
import { RenameSourceUseCase } from './rename-source.use-case.ts';
import { RevertGitUseCase } from './revert-git.use-case.ts';
import { SetDefaultSourceUseCase } from './set-default-source.use-case.ts';
import { SetGitHooksConfigUseCase } from './set-git-hooks-config.use-case.ts';
import { SetGitIdentityUseCase } from './set-git-identity.use-case.ts';
import { SetGitRemoteUseCase } from './set-git-remote.use-case.ts';
import { SetSourceAvailabilityUseCase } from './set-source-availability.use-case.ts';
import { SetSourceVisibilityUseCase } from './set-source-visibility.use-case.ts';
import { GetSourceDestinationDefaultUseCase } from './source-destination-default.use-case.ts';
import { SourcePathResolver } from './source-path-resolver.ts';
import { SourcePathView } from './source-path-view.ts';
import { SourceViewMapper } from './source-view.mapper.ts';
import { SourcesToolsProvider } from './sources-tools.provider.ts';
import { StageGitUseCase } from './stage-git.use-case.ts';
import { SwitchWorktreeBranchUseCase } from './switch-worktree-branch.use-case.ts';
import { UnstageGitUseCase } from './unstage-git.use-case.ts';
import { UpdateGitBranchUseCase } from './update-git-branch.use-case.ts';

@Module({
  providers: [
    EnsureWorkspaceUseCase,
    ListSourcesUseCase,
    GetSourceUseCase,
    GetSourceHostStatusUseCase,
    GetSourceLocationUseCase,
    SourcePathView,
    SourcePathResolver,
    GetSourceDestinationDefaultUseCase,
    BrowseHostDirsUseCase,
    CreateHostDirUseCase,
    AttachLocalFolderUseCase,
    AttachGitUseCase,
    AttachSshSourceUseCase,
    SourceViewMapper,
    GitCredentialUseCase,
    PrepareGitSourceUseCase,
    GitWorktreeResolver,
    RefreshAllSourceVcsUseCase,
    RefreshSourceVcsUseCase,
    RefreshGitSourceUseCase,
    RecoverSourceOperationUseCase,
    RelocateSourceUseCase,
    PreviewRepositoryWorktreeUseCase,
    SwitchWorktreeBranchUseCase,
    ListGitBranchesUseCase,
    GetGitStatusUseCase,
    GetGitFileStatusUseCase,
    RefreshGitFileStatusUseCase,
    GetGitSourceSummaryUseCase,
    GetGitMachineInfoUseCase,
    GetOrgGitFileStatusUseCase,
    GetOrgGitSummaryUseCase,
    GetGitDiffUseCase,
    GetGitLogUseCase,
    GetGitShowUseCase,
    GetGitHeadMessageUseCase,
    StageGitUseCase,
    UnstageGitUseCase,
    DiscardGitUseCase,
    CommitGitUseCase,
    GenerateCommitMessageUseCase,
    PushGitUseCase,
    PullGitUseCase,
    FetchGitUseCase,
    RevertGitUseCase,
    MergeGitBranchUseCase,
    CreateGitBranchUseCase,
    DeleteGitBranchUseCase,
    DeleteGitTagUseCase,
    DeleteRemoteBranchUseCase,
    CompareGitRefsUseCase,
    RebaseGitBranchUseCase,
    RenameGitBranchUseCase,
    UpdateGitBranchUseCase,
    GetGitHooksUseCase,
    GetGitHookUseCase,
    PutGitHookUseCase,
    DeleteGitHookUseCase,
    SetGitHooksConfigUseCase,
    CreateRepositoryWorktreeUseCase,
    ListRepositoryWorktreesUseCase,
    DeleteRepositoryWorktreeUseCase,
    InitGitUseCase,
    DetachSourceUseCase,
    SetSourceVisibilityUseCase,
    RenameSourceUseCase,
    SetDefaultSourceUseCase,
    SetGitRemoteUseCase,
    SetGitIdentityUseCase,
    SetSourceAvailabilityUseCase,
    SourcesToolsProvider,
  ],
  exports: [
    EnsureWorkspaceUseCase,
    ListSourcesUseCase,
    GetSourceUseCase,
    GetSourceHostStatusUseCase,
    GetSourceLocationUseCase,
    SourcePathView,
    SourcePathResolver,
    GetSourceDestinationDefaultUseCase,
    BrowseHostDirsUseCase,
    CreateHostDirUseCase,
    AttachLocalFolderUseCase,
    AttachGitUseCase,
    AttachSshSourceUseCase,
    SourceViewMapper,
    GitCredentialUseCase,
    PrepareGitSourceUseCase,
    GitWorktreeResolver,
    RefreshAllSourceVcsUseCase,
    RefreshSourceVcsUseCase,
    RefreshGitSourceUseCase,
    RecoverSourceOperationUseCase,
    RelocateSourceUseCase,
    PreviewRepositoryWorktreeUseCase,
    SwitchWorktreeBranchUseCase,
    ListGitBranchesUseCase,
    GetGitStatusUseCase,
    GetGitFileStatusUseCase,
    RefreshGitFileStatusUseCase,
    GetGitSourceSummaryUseCase,
    GetGitMachineInfoUseCase,
    GetOrgGitFileStatusUseCase,
    GetOrgGitSummaryUseCase,
    GetGitDiffUseCase,
    GetGitLogUseCase,
    GetGitShowUseCase,
    GetGitHeadMessageUseCase,
    StageGitUseCase,
    UnstageGitUseCase,
    DiscardGitUseCase,
    CommitGitUseCase,
    GenerateCommitMessageUseCase,
    PushGitUseCase,
    PullGitUseCase,
    FetchGitUseCase,
    RevertGitUseCase,
    MergeGitBranchUseCase,
    CreateGitBranchUseCase,
    DeleteGitBranchUseCase,
    DeleteGitTagUseCase,
    DeleteRemoteBranchUseCase,
    CompareGitRefsUseCase,
    RebaseGitBranchUseCase,
    RenameGitBranchUseCase,
    UpdateGitBranchUseCase,
    GetGitHooksUseCase,
    GetGitHookUseCase,
    PutGitHookUseCase,
    DeleteGitHookUseCase,
    SetGitHooksConfigUseCase,
    CreateRepositoryWorktreeUseCase,
    ListRepositoryWorktreesUseCase,
    DeleteRepositoryWorktreeUseCase,
    InitGitUseCase,
    DetachSourceUseCase,
    SetSourceVisibilityUseCase,
    RenameSourceUseCase,
    SetDefaultSourceUseCase,
    SetGitRemoteUseCase,
    SetGitIdentityUseCase,
    SetSourceAvailabilityUseCase,
  ],
})
export class SourceUseCaseModule {}
