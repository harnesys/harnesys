import type { HarnessResumeAnswer, HarnessStreamEvent, HarnessTurnInput } from 'harnesys';

export interface HarnessEnvironment {
  readonly pathEnv: string;
  readonly binaryPath: string | null;
}

export interface HarnessProbeResult {
  available: boolean;
  unavailableReason?: 'binary_missing' | 'auth_missing' | 'version_unsupported' | 'failed';
  minimumVersion?: string;
  installedVersion?: string;
}

export interface HarnessModelInfo {
  id: string;
  label: string;
  provider?: string;
  providerLabel?: string;
  model?: string;
  efforts?: string[];
  defaultEffort?: string;
  variants?: string[];
  default?: boolean;
}

export interface HarnessMcpServerConfig {
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

export interface HarnessSessionInput {
  orgId: string;
  threadId: string;
  agentId: string;
  cwd: string;
  instructions: string;
  model?: string;
  effort?: string;
  mode?: string;
  options?: Record<string, unknown>;
  env: Record<string, string>;
  binaryPath?: string | null;
  mcpServers?: HarnessMcpServerConfig[];
  persistSession: boolean;
  resumeNativeSessionId?: string;
}

export interface HarnessTurnRequest {
  input: HarnessTurnInput | null;
  resume?: HarnessResumeAnswer | null;
  signal?: AbortSignal;
}

export interface HarnessPermissionReply {
  approved: boolean;
  note?: string;
  payload?: unknown;
}

export interface HarnessDriverSession {
  readonly driverId: string;
  readonly nativeSessionId: string | null;
  runTurn(request: HarnessTurnRequest): AsyncIterable<HarnessStreamEvent>;
  respondPermission(requestId: string, reply: HarnessPermissionReply): Promise<void>;
  cancel(reason: string): Promise<void>;
  close(): Promise<void>;
}

export interface HarnessDriver {
  readonly id: string;
  readonly label: string;
  probe(environment: HarnessEnvironment): Promise<HarnessProbeResult>;
  listModels?(environment: HarnessEnvironment): Promise<HarnessModelInfo[]>;
  createSession(input: HarnessSessionInput): Promise<HarnessDriverSession>;
  resumeSession?(
    input: HarnessSessionInput & { nativeSessionId: string },
  ): Promise<HarnessDriverSession>;
}
