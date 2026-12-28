import type { TerminalSessionOrigin, TerminalSessionRecord } from '@harnesys/studio-shared';
import type { ProcessJobRegistry, ProcessJobTarget } from 'harnesys';

export type TerminalDataListener = (chunk: string) => void;

export type TerminalExitListener = (code: number | null) => void;

export interface OpenTerminalStreamInput {
  orgId: string;
  cwd: string;
  title: string;
  origin: TerminalSessionOrigin;
  readOnly?: boolean;
  onStop?: () => void;
}

export interface TerminalStreamHandle {
  readonly id: string;
  append(chunk: string): void;
  finish(exitCode: number | null): void;
}

export interface CreateTerminalSessionInput {
  projectId: string;
  cwd: string;
  orgId: string;
  shell?: string;
  target?: ProcessJobTarget;
  command?: string;
  title?: string;
  hostId?: string;
}

export interface TerminalScrollback {
  text: string;
  truncated: boolean;
}

export interface TerminalJobSnapshot {
  id: string;
  title: string;
  cwd: string;
  createdAt: string;
  status: string;
  exitCode: number | null;
  origin?: 'user' | 'agent';
  name?: string;
  orgId: string;
  target?: unknown;
}

export interface TerminalSessionListOptions {
  orgId?: string;
  includeArchived?: boolean;
}

export abstract class TerminalSessionsPort {
  abstract list(projectId: string, options?: TerminalSessionListOptions): TerminalSessionRecord[];
  abstract listAll(orgId?: string, options?: TerminalSessionListOptions): TerminalSessionRecord[];
  abstract get(sessionId: string, orgId?: string): TerminalSessionRecord | null;
  abstract create(input: CreateTerminalSessionInput): TerminalSessionRecord;
  abstract openStream(input: OpenTerminalStreamInput): TerminalStreamHandle;
  abstract upsertExternal(job: TerminalJobSnapshot): void;
  abstract jobRegistry(): ProcessJobRegistry;
  abstract write(sessionId: string, data: string): boolean;
  abstract rename(sessionId: string, title: string, orgId?: string): TerminalSessionRecord | null;
  abstract resize(sessionId: string, cols: number, rows: number): boolean;
  abstract subscribe(
    sessionId: string,
    onData: TerminalDataListener,
    onExit?: TerminalExitListener,
  ): (() => void) | null;
  abstract scrollback(sessionId: string): TerminalScrollback | null;
  abstract stop(sessionId: string, orgId?: string): boolean;
  abstract delete(sessionId: string, orgId?: string): boolean;
  abstract archive(sessionId: string, orgId?: string): TerminalSessionRecord | null;
  abstract unarchive(sessionId: string, orgId?: string): TerminalSessionRecord | null;
  abstract listArchived(orgId?: string): TerminalSessionRecord[];
  abstract deleteArchivedBefore(cutoff: string, orgId?: string): number;
}
