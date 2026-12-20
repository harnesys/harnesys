export interface WorkflowArtifactWriteInput {
  orgId: string;
  runId: string;
  artifactId: string;
  contentType: string;
  bytes: Uint8Array;
}

export abstract class WorkflowArtifactStorePort {
  abstract write(input: WorkflowArtifactWriteInput): Promise<{ storageRef: string }>;
  abstract read(orgId: string, storageRef: string): Promise<Uint8Array | undefined>;
  abstract delete(orgId: string, storageRef: string): Promise<void>;
}
