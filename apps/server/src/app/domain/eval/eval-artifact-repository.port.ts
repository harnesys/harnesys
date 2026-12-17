import type { EvalTrialArtifact } from '@harnesys/contracts';
import type { EvalArtifactManifest } from './eval-artifact.port.ts';

export interface EvalArtifactListFilter {
  trialId?: string;
  runId?: string;
}

export abstract class EvalArtifactRepositoryPort {
  abstract persist(
    orgId: string,
    benchId: string,
    trialId: string,
    runId: string,
    manifest: EvalArtifactManifest,
  ): Promise<void>;
  abstract listArtifacts(
    orgId: string,
    benchId: string,
    filter?: EvalArtifactListFilter,
  ): Promise<EvalTrialArtifact[]>;
}
