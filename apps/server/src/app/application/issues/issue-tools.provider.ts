import { Injectable } from '@harnesys/brix';
import { setIssueToolsDeps } from '../../infra/runtime/packs/issue-tools.holder.ts';
import type { OrgIssueDeps } from '../../infra/runtime/packs/org-issue.port.ts';
import { SetBoardWatchdogUseCase } from '../escalation/board-watchdog-set.use-case.ts';
import { EscalateIssueUseCase } from '../escalation/escalate-issue.use-case.ts';
import { ListSourcesUseCase } from '../source/list-sources.use-case.ts';
import { AddBoardStatusUseCase } from './add-board-status.use-case.ts';
import { AddIssueCommentUseCase } from './add-issue-comment.use-case.ts';
import { AddIssueDependencyUseCase } from './add-issue-dependency.use-case.ts';
import { AddIssueSourceAttachmentUseCase } from './add-issue-source-attachment.use-case.ts';
import { AssignIssueUseCase } from './assign-issue.use-case.ts';
import { CreateIssueUseCase } from './create-issue.use-case.ts';
import { CreateIssueBoardUseCase } from './create-issue-board.use-case.ts';
import { CreateIssueLabelUseCase } from './create-issue-label.use-case.ts';
import { DeleteIssueBoardUseCase } from './delete-issue-board.use-case.ts';
import { DeleteIssueLabelUseCase } from './delete-issue-label.use-case.ts';
import { GetIssueUseCase } from './get-issue.use-case.ts';
import { ListIssueBoardsUseCase } from './list-issue-boards.use-case.ts';
import { ListIssueLabelsUseCase } from './list-issue-labels.use-case.ts';
import { ListIssuesUseCase } from './list-issues.use-case.ts';
import { NudgeIssueUseCase } from './nudge-issue.use-case.ts';
import { PreviewBoardRulesUseCase } from './preview-board-rules.use-case.ts';
import { RecordIssueVerdictUseCase } from './record-issue-verdict.use-case.ts';
import { RedispatchIssueUseCase } from './redispatch-issue.use-case.ts';
import { RemoveBoardRuleUseCase } from './remove-board-rule.use-case.ts';
import { RemoveBoardStatusUseCase } from './remove-board-status.use-case.ts';
import { RemoveIssueDependencyUseCase } from './remove-issue-dependency.use-case.ts';
import { ReorderBoardStatusesUseCase } from './reorder-board-statuses.use-case.ts';
import { SaveBoardRuleUseCase } from './save-board-rule.use-case.ts';
import { SetIssueArchiveUseCase } from './set-issue-archive.use-case.ts';
import { SetIssueBoardArchiveUseCase } from './set-issue-board-archive.use-case.ts';
import { UpdateBoardStatusUseCase } from './update-board-status.use-case.ts';
import { UpdateIssueUseCase } from './update-issue.use-case.ts';
import { UpdateIssueBoardUseCase } from './update-issue-board.use-case.ts';
import { UpdateIssueStatusUseCase } from './update-issue-status.use-case.ts';

@Injectable()
export class IssueToolsProvider {
  constructor(
    private readonly listBoards: ListIssueBoardsUseCase,
    private readonly listSources: ListSourcesUseCase,
    private readonly listIssues: ListIssuesUseCase,
    private readonly getIssue: GetIssueUseCase,
    private readonly createIssue: CreateIssueUseCase,
    private readonly updateIssue: UpdateIssueUseCase,
    private readonly setIssueArchive: SetIssueArchiveUseCase,
    private readonly updateStatus: UpdateIssueStatusUseCase,
    private readonly assignIssue: AssignIssueUseCase,
    private readonly escalateIssue: EscalateIssueUseCase,
    private readonly nudgeIssue: NudgeIssueUseCase,
    private readonly previewBoardRules: PreviewBoardRulesUseCase,
    private readonly recordIssueVerdict: RecordIssueVerdictUseCase,
    private readonly redispatchIssue: RedispatchIssueUseCase,
    private readonly addComment: AddIssueCommentUseCase,
    private readonly addDependency: AddIssueDependencyUseCase,
    private readonly removeDependency: RemoveIssueDependencyUseCase,
    private readonly addSourceAttachment: AddIssueSourceAttachmentUseCase,
    private readonly listLabels: ListIssueLabelsUseCase,
    private readonly createLabel: CreateIssueLabelUseCase,
    private readonly createBoard: CreateIssueBoardUseCase,
    private readonly updateBoard: UpdateIssueBoardUseCase,
    private readonly addBoardStatus: AddBoardStatusUseCase,
    private readonly updateBoardStatus: UpdateBoardStatusUseCase,
    private readonly removeBoardStatus: RemoveBoardStatusUseCase,
    private readonly reorderBoardStatuses: ReorderBoardStatusesUseCase,
    private readonly setBoardArchive: SetIssueBoardArchiveUseCase,
    private readonly deleteBoard: DeleteIssueBoardUseCase,
    private readonly deleteLabel: DeleteIssueLabelUseCase,
    private readonly saveBoardRule: SaveBoardRuleUseCase,
    private readonly removeBoardRule: RemoveBoardRuleUseCase,
    private readonly setBoardWatchdog: SetBoardWatchdogUseCase,
  ) {
    const deps: OrgIssueDeps = {
      listBoards: this.listBoards,
      listSources: this.listSources,
      listIssues: this.listIssues,
      getIssue: this.getIssue,
      createIssue: this.createIssue,
      updateIssue: this.updateIssue,
      setIssueArchive: this.setIssueArchive,
      updateStatus: this.updateStatus,
      assignIssue: this.assignIssue,
      escalateIssue: this.escalateIssue,
      nudgeIssue: this.nudgeIssue,
      previewBoardRules: this.previewBoardRules,
      recordIssueVerdict: this.recordIssueVerdict,
      redispatchIssue: this.redispatchIssue,
      addComment: this.addComment,
      addDependency: this.addDependency,
      removeDependency: this.removeDependency,
      addSourceAttachment: this.addSourceAttachment,
      listLabels: this.listLabels,
      createLabel: this.createLabel,
      createBoard: this.createBoard,
      updateBoard: this.updateBoard,
      addBoardStatus: this.addBoardStatus,
      updateBoardStatus: this.updateBoardStatus,
      removeBoardStatus: this.removeBoardStatus,
      reorderBoardStatuses: this.reorderBoardStatuses,
      setBoardArchive: this.setBoardArchive,
      deleteBoard: this.deleteBoard,
      deleteLabel: this.deleteLabel,
      saveBoardRule: this.saveBoardRule,
      removeBoardRule: this.removeBoardRule,
      setBoardWatchdog: this.setBoardWatchdog,
    };
    setIssueToolsDeps(deps);
  }
}
