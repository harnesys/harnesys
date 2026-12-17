import type {
  CapabilityScope,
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
} from 'harnesys';
import { EvalLabToolsPort } from 'harnesys';
import type { EvalLabToolsService } from '../../../application/eval/eval-lab-tools.service.ts';

export class OrgEvalLabToolsPort extends EvalLabToolsPort {
  constructor(private readonly tools: EvalLabToolsService) {
    super();
  }

  override listPresets(
    scope: CapabilityScope,
    input: EvalLabListPresetsInput,
  ): Promise<EvalLabListPresetsResult> {
    return this.tools.listPresets(scope, input);
  }

  override listVariants(
    scope: CapabilityScope,
    input: EvalLabListVariantsInput,
  ): Promise<EvalLabListVariantsResult> {
    return this.tools.listVariants(scope, input);
  }

  override createVariant(
    scope: CapabilityScope,
    input: EvalLabCreateVariantInput,
  ): Promise<EvalLabCreateVariantResult> {
    return this.tools.createVariant(scope, input);
  }

  override createExperiment(
    scope: CapabilityScope,
    input: EvalLabCreateExperimentInput,
  ): Promise<EvalLabCreateExperimentResult> {
    return this.tools.createExperiment(scope, input);
  }

  override startExperiment(
    scope: CapabilityScope,
    input: EvalLabStartExperimentInput,
  ): Promise<EvalLabStartExperimentResult> {
    return this.tools.startExperiment(scope, input);
  }

  override getExperiment(
    scope: CapabilityScope,
    input: EvalLabGetExperimentInput,
  ): Promise<EvalLabGetExperimentResult> {
    return this.tools.getExperiment(scope, input);
  }

  override compareVariants(
    scope: CapabilityScope,
    input: EvalLabCompareVariantsInput,
  ): Promise<EvalLabCompareVariantsResult> {
    return this.tools.compareVariants(scope, input);
  }

  override getTrialTrace(
    scope: CapabilityScope,
    input: EvalLabGetTrialTraceInput,
  ): Promise<EvalLabGetTrialTraceResult> {
    return this.tools.getTrialTrace(scope, input);
  }

  override cancelExperiment(
    scope: CapabilityScope,
    input: EvalLabCancelExperimentInput,
  ): Promise<EvalLabCancelExperimentResult> {
    return this.tools.cancelExperiment(scope, input);
  }

  override listExperiments(
    scope: CapabilityScope,
    input: EvalLabListExperimentsInput,
  ): Promise<EvalLabListExperimentsResult> {
    return this.tools.listExperiments(scope, input);
  }
}
