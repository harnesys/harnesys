import type { CapabilityScope } from '../domain/pack.ts';
import type {
  EvalLabCancelExperimentInput,
  EvalLabCancelExperimentResult,
  EvalLabCompareVariantsInput,
  EvalLabCompareVariantsResult,
  EvalLabCreateExperimentInput,
  EvalLabCreateExperimentResult,
  EvalLabCreateVariantInput,
  EvalLabCreateVariantResult,
  EvalLabGetExperimentInput,
  EvalLabGetExperimentResult,
  EvalLabGetTrialTraceInput,
  EvalLabGetTrialTraceResult,
  EvalLabListExperimentsInput,
  EvalLabListExperimentsResult,
  EvalLabListPresetsInput,
  EvalLabListPresetsResult,
  EvalLabListVariantsInput,
  EvalLabListVariantsResult,
  EvalLabStartExperimentInput,
  EvalLabStartExperimentResult,
} from './eval-lab-tools.types.ts';

export type * from './eval-lab-tools.types.ts';

export abstract class EvalLabToolsPort {
  abstract listPresets(
    scope: CapabilityScope,
    input: EvalLabListPresetsInput,
  ): Promise<EvalLabListPresetsResult>;
  abstract listVariants(
    scope: CapabilityScope,
    input: EvalLabListVariantsInput,
  ): Promise<EvalLabListVariantsResult>;
  abstract createVariant(
    scope: CapabilityScope,
    input: EvalLabCreateVariantInput,
  ): Promise<EvalLabCreateVariantResult>;
  abstract createExperiment(
    scope: CapabilityScope,
    input: EvalLabCreateExperimentInput,
  ): Promise<EvalLabCreateExperimentResult>;
  abstract startExperiment(
    scope: CapabilityScope,
    input: EvalLabStartExperimentInput,
  ): Promise<EvalLabStartExperimentResult>;
  abstract getExperiment(
    scope: CapabilityScope,
    input: EvalLabGetExperimentInput,
  ): Promise<EvalLabGetExperimentResult>;
  abstract compareVariants(
    scope: CapabilityScope,
    input: EvalLabCompareVariantsInput,
  ): Promise<EvalLabCompareVariantsResult>;
  abstract getTrialTrace(
    scope: CapabilityScope,
    input: EvalLabGetTrialTraceInput,
  ): Promise<EvalLabGetTrialTraceResult>;
  abstract cancelExperiment(
    scope: CapabilityScope,
    input: EvalLabCancelExperimentInput,
  ): Promise<EvalLabCancelExperimentResult>;
  abstract listExperiments(
    scope: CapabilityScope,
    input: EvalLabListExperimentsInput,
  ): Promise<EvalLabListExperimentsResult>;
}
