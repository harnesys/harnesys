export { AGENT_THREAD_KINDS, useAgentsDisplayStore } from './model/agents-display.store';
export {
  type ApprovalChimeScheme,
  ensureApprovalChimeUnlock,
  getApprovalChimeScheme,
  isApprovalChimeMuted,
  notifyApprovalRequested,
  previewApprovalChime,
  setApprovalChimeMuted,
  setApprovalChimeScheme,
} from './model/approval-chime';
export { useAssistantWindowSync } from './model/assistant-window-sync';
export { type InspectorTab, useDeskStore } from './model/desk.store';
export {
  flushPersistDeskChrome,
  hydrateDeskChrome,
  schedulePersistDeskChrome,
  setDeskWorkspaceReader,
  setDeskWorkspaceWriter,
} from './model/desk-chrome';
export {
  DESK_QUERY_KEY,
  deskAutomationsQueryKey,
  deskBoardsQuery,
  deskGitSummaryQuery,
  deskIssuesQuery,
  deskTerminalsKey,
  deskThreadsQuery,
  deskWorkflowThreadsQuery,
} from './model/desk-queries';
export {
  type DeskSliceName,
  SIDEBAR_DESK_SLICES,
  THREAD_DESK_SLICES,
  useDeskReady,
} from './model/desk-store-sync';
export { loadEarlier } from './model/load-earlier';
export { scheduleMarkAllThreadsRead } from './model/mark-all-threads-read';
export {
  cachedThreadUnread,
  scheduleMarkThreadRead,
} from './model/mark-thread-read';
export {
  getSyncedOrgId,
  resetAllClientStores,
  resetOrgState,
  resetSyncedOrgId,
  setSyncedOrgId,
} from './model/org-reset';
export { ensureThreadCached, refreshThread } from './model/refresh-thread';
export { syncThreadFiles } from './model/thread-files-sync';
export {
  useAgentHasUnread,
  useAgentLiveStatus,
  useThreadWaiting,
} from './model/use-agent-live-status';
export {
  useAgentsInProjects,
  useAgentThreads,
  useAutomationsInProjects,
  useDesk,
  useDeskSelection,
  useErroredThreads,
  useProjectAgents,
  useSelectedAgent,
  useSelectedThread,
  useThreadEvents,
  useWaitingThreads,
} from './model/use-desk';
export { useOrgTerminals } from './model/use-org-terminals';
export { DeskSync } from './ui/desk-sync';
export { OrgDeskSync } from './ui/org-desk-sync';
