import type { ModelBinding, ModelKind } from 'harnesys';

export interface ModelProbeOutcome {
  summary: string;
  detail?: string;
  usage?: unknown;
}

export abstract class ModelProbePort {
  abstract probe(binding: ModelBinding, kind: ModelKind): Promise<ModelProbeOutcome>;
}
