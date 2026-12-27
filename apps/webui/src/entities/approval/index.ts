export {
  approvalsScopeKey,
  decideInbox,
  getInboxApproval,
  type InboxApprovalRecord,
  type InboxDecideInput,
  listApprovals,
} from './api/approval';
export {
  approvalsQuery,
  deciderLabel,
  kindLabel,
  parksRun,
  pendingAgentChangeOf,
  statusLabel,
  statusTone,
} from './model/approval';
export {
  type ApprovalScope,
  type ApprovalTarget,
  alwaysAllowLabelOf,
  defaultFileScope,
  defaultShellScope,
  type FileScopeOption,
  fileScopeOptions,
  isSingleSegment,
  ruleOf,
  type ShellScopeOption,
  shellScopeHint,
  shellScopeOptions,
} from './model/approval-scope';
export { applyApprovalFrame } from './model/patch-approval';
export type { ShellCommandView, ShellVerdict } from './model/shell-command';
export { programOfCommand, shellCommandOf } from './model/shell-command';
export { ApprovalButtons } from './ui/approval-buttons';
export {
  FileBlockCheckbox,
  FileScopeCrumbs,
  RememberPanel,
} from './ui/approval-scope';
export { ShellCommandBlock } from './ui/shell-approval-card';
