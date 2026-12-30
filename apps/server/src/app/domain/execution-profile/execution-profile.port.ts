import type {
  CreateExecutionProfileInput,
  ExecutionProfileRecord,
  HostSandboxMode,
  ProfileUsage,
  UpdateExecutionProfileInput,
} from './execution-profile.ts';

export abstract class ExecutionProfilePort {
  abstract list(orgId: string): Promise<ExecutionProfileRecord[]>;
  abstract findById(orgId: string, profileId: string): Promise<ExecutionProfileRecord | undefined>;
  abstract findByName(orgId: string, name: string): Promise<ExecutionProfileRecord | undefined>;
  abstract insert(
    orgId: string,
    input: CreateExecutionProfileInput,
  ): Promise<ExecutionProfileRecord>;
  abstract update(
    orgId: string,
    profileId: string,
    input: UpdateExecutionProfileInput,
  ): Promise<ExecutionProfileRecord>;
  abstract setNodes(
    orgId: string,
    profileId: string,
    nodeIds: string[],
  ): Promise<ExecutionProfileRecord>;
  abstract removeNodeFromAll(orgId: string, nodeId: string): Promise<void>;
  abstract getDefault(orgId: string): Promise<string | undefined>;
  abstract setDefault(orgId: string, profileId: string): Promise<void>;
  abstract getDefaultHostSandboxMode(orgId: string): Promise<HostSandboxMode>;
  abstract setDefaultHostSandboxMode(orgId: string, mode: HostSandboxMode): Promise<void>;
  abstract delete(orgId: string, profileId: string): Promise<void>;
  abstract ensureLocalDefault(orgId: string, relayNodeId: string): Promise<ExecutionProfileRecord>;
  abstract countUsage(orgId: string, profileId: string): Promise<ProfileUsage>;
}
