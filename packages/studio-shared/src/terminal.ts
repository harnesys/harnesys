export type TerminalSessionOrigin = 'user' | 'agent' | 'automation';
export interface TerminalSessionRecord {
  id: string;
  projectId: string;
  title: string;
  cwd: string;
  createdAt: string;
  archivedAt: string | null;
  exitCode: number | null;
  exited: boolean;
  origin: TerminalSessionOrigin;
  orgId?: string;
  name?: string;
  target?: string;
  hostId?: string;
  readOnly?: boolean;
}
export type TerminalWatchEvent =
  | { type: 'changed'; session: TerminalSessionRecord }
  | { type: 'removed'; sessionId: string };
