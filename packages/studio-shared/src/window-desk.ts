export type HostNodeStatus = 'ready' | 'unavailable';
export interface WindowBootstrapHost {
  id: string;
  name: string;
  token: string;
}
export interface HostNetworkAddress {
  address: string;
  scope: 'lan' | 'vpn' | 'external';
  iface?: string;
}
export interface HostNetworkResponse {
  port: number;
  mdnsName: string | null;
  addresses: HostNetworkAddress[];
}
export interface ProjectRecord {
  id: string;
  name: string;
  path: string | null;
  pathKind: 'local' | 'remote' | null;
  createdAt: string;
  color?: string | null;
  status?: HostNodeStatus;
}
export type IdeTabKind =
  | 'thread'
  | 'file'
  | 'page'
  | 'spawn'
  | 'diff'
  | 'schedule'
  | 'webhook'
  | 'terminal'
  | 'board'
  | 'dashboard'
  | 'feed'
  | 'attachment'
  | 'thread-file'
  | 'preview'
  | 'git-history';
export interface PersistedFileRef {
  source: 'project' | 'thread' | 'thread-attachment' | 'issue-attachment' | 'feed-attachment';
  projectId?: string;
  path?: string;
  worktreeId?: string;
  worktreeBranch?: string;
  threadId?: string;
  issueId?: string;
  orgId?: string;
  entryId?: string;
  attachmentId?: string;
  name?: string;
  mediaType?: string;
}
export interface PersistedIdeTab {
  id: string;
  kind: IdeTabKind;
  projectId: string;
  target?: PersistedFileRef;
  agentId?: string;
  threadId?: string;
  spawnId?: string;
  scheduleId?: string;
  webhookId?: string;
  terminalSessionId?: string;
  boardId?: string;
  dashboardId?: string;
  feedId?: string;
  issueId?: string;
  attachmentId?: string;
  mediaType?: string;
  path?: string;
  worktreeId?: string;
  worktreeHostId?: string;
  worktreeBranch?: string;
  dirty?: boolean;
  previewPort?: number;
  previewPath?: string;
  previewTitle?: string;
  previewUrl?: string;
}
export interface PersistedIdeGroup {
  id: string;
  tabIds: string[];
  activeId: string | null;
}
export interface PersistedIdeWorkspace {
  tabs: PersistedIdeTab[];
  activeId: string | null;
  activeGroupId?: string | null;
  groups?: PersistedIdeGroup[];
  layout?: unknown;
}
export interface WindowDesk {
  workspace: PersistedIdeWorkspace | null;
}
export type WindowDesksByOrg = Record<string, WindowDesk>;
export interface WindowBootstrap {
  host: WindowBootstrapHost;
  desk: WindowDesksByOrg;
}
