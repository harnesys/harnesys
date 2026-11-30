export interface HostExecInput {
  script?: string;
  argv?: readonly string[];
  stdin?: string;
  timeoutMs: number;
}

export interface HostExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export abstract class HostExecPort {
  abstract run(orgId: string, connectionId: string, input: HostExecInput): Promise<HostExecResult>;
}
