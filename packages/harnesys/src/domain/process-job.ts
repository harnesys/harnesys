import type { SandboxPolicy } from '@harnesys/contracts';

export type ProcessJobMode = 'pipes' | 'pty';
export type ProcessJobStatus = 'running' | 'exited' | 'killed' | 'timed_out';
export type ProcessJobOrigin = 'user' | 'agent';
export interface HostProcessJobTarget {
  kind: 'host';
}
export interface ContainerProcessJobTarget {
  kind: 'container';
  containerId: string;
  orgId: string;
  workspaceKey: string;
}
export interface SshProcessJobTarget {
  kind: 'ssh';
  host: string;
  user?: string;
  port?: number;
  controlPath?: string;
}
export type ProcessJobTarget =
  | HostProcessJobTarget
  | ContainerProcessJobTarget
  | SshProcessJobTarget;
export interface ProcessJobRecord {
  id: string;
  cwd: string;
  mode: ProcessJobMode;
  title: string;
  command: string;
  status: ProcessJobStatus;
  exitCode: number | null;
  createdAt: string;
  outputFile?: string;
  orgId?: string;
  threadId?: string;
  agentId?: string;
  name?: string;
  origin?: ProcessJobOrigin;
  /** True when the job's exit is reported back into its thread and may wake a new run. */
  notifyOnExit?: boolean;
  target?: ProcessJobTarget;
}
export interface ProcessJobReadResult {
  text: string;
  nextSince: number;
  truncated: boolean;
}
export interface ProcessJobStreams {
  /** Last up to the in-memory scrollback cap chars of stdout (full stream when it fits). */
  stdout: string;
  stderr: string;
  /** First chars of the stream when it exceeded the in-memory scrollback buffer. */
  stdoutHead?: string;
  stderrHead?: string;
  /** Total chars written to each stream; may exceed the retained buffers. */
  stdoutTotal?: number;
  stderrTotal?: number;
}
export interface ProcessJobStartInput {
  cwd: string;
  command: string;
  mode: ProcessJobMode;
  title?: string;
  orgId?: string;
  threadId?: string;
  agentId?: string;
  name?: string;
  origin?: ProcessJobOrigin;
  /** True when the job's exit is reported back into its thread and may wake a new run. */
  notifyOnExit?: boolean;
  outputDir?: string;
  env?: Record<string, string>;
  cols?: number;
  rows?: number;
  process?: ProcessJobTarget;
  osSandbox?: SandboxPolicy;
}
export interface ProcessJobRegistry {
  start(input: ProcessJobStartInput): ProcessJobRecord;
  get(id: string): ProcessJobRecord | null;
  getByName(orgId: string | undefined, name: string): ProcessJobRecord | null;
  list(filter?: {
    cwd?: string;
    orgId?: string;
    mode?: ProcessJobMode;
    name?: string;
  }): ProcessJobRecord[];
  read(
    id: string,
    opts?: {
      since?: number;
    },
  ): ProcessJobReadResult | null;
  /** Separate stdout/stderr buffers (PTY output is stdout). Optional for lightweight fakes. */
  readStreams?(id: string): ProcessJobStreams | null;
  write(id: string, data: string): boolean;
  rename(id: string, name: string): boolean;
  resize(id: string, cols: number, rows: number): boolean;
  subscribe(
    id: string,
    onData: (chunk: string) => void,
    onExit?: (code: number | null) => void,
  ): (() => void) | null;
  kill(id: string): boolean;
  delete(id: string): boolean;
  reapOrg(orgId: string): number;
}
