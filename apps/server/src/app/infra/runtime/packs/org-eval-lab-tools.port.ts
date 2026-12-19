import type {
  CapabilityScope,
  EvalLabAddParticipantInput,
  EvalLabCancelExperimentInput,
  EvalLabCancelExperimentResult,
  EvalLabCompareVariantsInput,
  EvalLabCompareVariantsResult,
  EvalLabCreateExperimentInput,
  EvalLabCreateExperimentResult,
  EvalLabCreateSuiteInput,
  EvalLabCreateSuiteResult,
  EvalLabCreateSuiteVersionInput,
  EvalLabCreateSuiteVersionResult,
  EvalLabCreateVariantInput,
  EvalLabCreateVariantResult,
  EvalLabDiffVariantInput,
  EvalLabDiffVariantResult,
  EvalLabExportSuiteInput,
  EvalLabExportSuiteResult,
  EvalLabForkPresetInput,
  EvalLabGetExperimentInput,
  EvalLabGetExperimentResult,
  EvalLabGetPresetInput,
  EvalLabGetPresetResult,
  EvalLabGetSuiteInput,
  EvalLabGetSuiteResult,
  EvalLabGetTrialTraceInput,
  EvalLabGetTrialTraceResult,
  EvalLabGetVariantInput,
  EvalLabGetVariantResult,
  EvalLabGradeTrialInput,
  EvalLabGradeTrialResult,
  EvalLabImportSuiteInput,
  EvalLabListExperimentsInput,
  EvalLabListExperimentsResult,
  EvalLabListPresetsInput,
  EvalLabListPresetsResult,
  EvalLabListRunnerModelsInput,
  EvalLabListRunnerModelsResult,
  EvalLabListRunnersResult,
  EvalLabListSuitesResult,
  EvalLabListVariantsInput,
  EvalLabListVariantsResult,
  EvalLabParticipantMutationResult,
  EvalLabPromoteVariantInput,
  EvalLabPromoteVariantResult,
  EvalLabRemoveParticipantInput,
  EvalLabRerunExperimentInput,
  EvalLabRetryTrialInput,
  EvalLabRetryTrialResult,
  EvalLabRunParticipantInput,
  EvalLabRunParticipantResult,
  EvalLabSetVerdictInput,
  EvalLabSetVerdictResult,
  EvalLabStartExperimentInput,
  EvalLabStartExperimentResult,
  EvalLabUpdateParticipantInput,
  EvalLabWaitExperimentInput,
  EvalLabWaitExperimentResult,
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

  override getPreset(
    scope: CapabilityScope,
    input: EvalLabGetPresetInput,
  ): Promise<EvalLabGetPresetResult> {
    return this.tools.getPreset(scope, input);
  }

  override listSuites(scope: CapabilityScope): Promise<EvalLabListSuitesResult> {
    return this.tools.listSuites(scope);
  }

  override getSuite(
    scope: CapabilityScope,
    input: EvalLabGetSuiteInput,
  ): Promise<EvalLabGetSuiteResult> {
    return this.tools.getSuite(scope, input);
  }

  override createSuite(
    scope: CapabilityScope,
    input: EvalLabCreateSuiteInput,
  ): Promise<EvalLabCreateSuiteResult> {
    return this.tools.createSuite(scope, input);
  }

  override forkPreset(
    scope: CapabilityScope,
    input: EvalLabForkPresetInput,
  ): Promise<EvalLabCreateSuiteResult> {
    return this.tools.forkPreset(scope, input);
  }

  override createSuiteVersion(
    scope: CapabilityScope,
    input: EvalLabCreateSuiteVersionInput,
  ): Promise<EvalLabCreateSuiteVersionResult> {
    return this.tools.createSuiteVersion(scope, input);
  }

  override importSuite(
    scope: CapabilityScope,
    input: EvalLabImportSuiteInput,
  ): Promise<EvalLabCreateSuiteResult> {
    return this.tools.importSuite(scope, input);
  }

  override exportSuite(
    scope: CapabilityScope,
    input: EvalLabExportSuiteInput,
  ): Promise<EvalLabExportSuiteResult> {
    return this.tools.exportSuite(scope, input);
  }

  override listRunners(scope: CapabilityScope): Promise<EvalLabListRunnersResult> {
    return this.tools.listRunners(scope);
  }

  override listRunnerModels(
    scope: CapabilityScope,
    input: EvalLabListRunnerModelsInput,
  ): Promise<EvalLabListRunnerModelsResult> {
    return this.tools.listRunnerModels(scope, input);
  }

  override listVariants(
    scope: CapabilityScope,
    input: EvalLabListVariantsInput,
  ): Promise<EvalLabListVariantsResult> {
    return this.tools.listVariants(scope, input);
  }

  override getVariant(
    scope: CapabilityScope,
    input: EvalLabGetVariantInput,
  ): Promise<EvalLabGetVariantResult> {
    return this.tools.getVariant(scope, input);
  }

  override diffVariant(
    scope: CapabilityScope,
    input: EvalLabDiffVariantInput,
  ): Promise<EvalLabDiffVariantResult> {
    return this.tools.diffVariant(scope, input);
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

  override addParticipant(
    scope: CapabilityScope,
    input: EvalLabAddParticipantInput,
  ): Promise<EvalLabParticipantMutationResult> {
    return this.tools.addParticipant(scope, input);
  }

  override updateParticipant(
    scope: CapabilityScope,
    input: EvalLabUpdateParticipantInput,
  ): Promise<EvalLabParticipantMutationResult> {
    return this.tools.updateParticipant(scope, input);
  }

  override removeParticipant(
    scope: CapabilityScope,
    input: EvalLabRemoveParticipantInput,
  ): Promise<EvalLabParticipantMutationResult> {
    return this.tools.removeParticipant(scope, input);
  }

  override startExperiment(
    scope: CapabilityScope,
    input: EvalLabStartExperimentInput,
  ): Promise<EvalLabStartExperimentResult> {
    return this.tools.startExperiment(scope, input);
  }

  override rerunExperiment(
    scope: CapabilityScope,
    input: EvalLabRerunExperimentInput,
  ): Promise<EvalLabStartExperimentResult> {
    return this.tools.rerunExperiment(scope, input);
  }

  override runParticipant(
    scope: CapabilityScope,
    input: EvalLabRunParticipantInput,
  ): Promise<EvalLabRunParticipantResult> {
    return this.tools.runParticipant(scope, input);
  }

  override retryTrial(
    scope: CapabilityScope,
    input: EvalLabRetryTrialInput,
  ): Promise<EvalLabRetryTrialResult> {
    return this.tools.retryTrial(scope, input);
  }

  override cancelParticipant(
    scope: CapabilityScope,
    input: EvalLabRunParticipantInput,
  ): Promise<EvalLabRunParticipantResult> {
    return this.tools.cancelParticipant(scope, input);
  }

  override getExperiment(
    scope: CapabilityScope,
    input: EvalLabGetExperimentInput,
  ): Promise<EvalLabGetExperimentResult> {
    return this.tools.getExperiment(scope, input);
  }

  override waitExperiment(
    scope: CapabilityScope,
    input: EvalLabWaitExperimentInput,
  ): Promise<EvalLabWaitExperimentResult> {
    return this.tools.waitExperiment(scope, input);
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

  override gradeTrial(
    scope: CapabilityScope,
    input: EvalLabGradeTrialInput,
  ): Promise<EvalLabGradeTrialResult> {
    return this.tools.gradeTrial(scope, input);
  }

  override setVerdict(
    scope: CapabilityScope,
    input: EvalLabSetVerdictInput,
  ): Promise<EvalLabSetVerdictResult> {
    return this.tools.setVerdict(scope, input);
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

  override promoteVariant(
    scope: CapabilityScope,
    input: EvalLabPromoteVariantInput,
  ): Promise<EvalLabPromoteVariantResult> {
    return this.tools.promoteVariant(scope, input);
  }
}
