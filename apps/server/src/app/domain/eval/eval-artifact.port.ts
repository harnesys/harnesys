import type { EvalArtifactKind } from '@harnesys/contracts';

export interface EvalArtifactManifestFile {
  path: string;
  sha256: string;
  sizeBytes: number;
  executable: boolean;
}

export interface EvalArtifactManifestRow {
  kind: EvalArtifactKind;
  path: string;
  sha256: string;
  sizeBytes: number;
  contentText: string | null;
  truncated: boolean;
}

export interface EvalArtifactManifest {
  files: EvalArtifactManifestFile[];
  artifacts: EvalArtifactManifestRow[];
}

export interface EvalArtifactSummary {
  initial: EvalArtifactManifest;
  collected: EvalArtifactManifest;
}

export interface EvalArtifactCollectInput {
  orgId: string;
  benchId: string;
  trialId: string;
  runId: string;
  caseId: string;
  workspaceDir: string | null;
  initialManifest: EvalArtifactManifest;
  finalText: string | null;
}

export abstract class EvalArtifactCollectorPort {
  abstract collect(input: EvalArtifactCollectInput): Promise<EvalArtifactManifest>;
}
