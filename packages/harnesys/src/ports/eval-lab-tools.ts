import type { CapabilityScope } from '../domain/pack.ts';
import type {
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
} from './eval-lab-tools.types.ts';

export type * from './eval-lab-tools.types.ts';

export abstract class EvalLabToolsPort {
  abstract listPresets(
    scope: CapabilityScope,
    input: EvalLabListPresetsInput,
  ): Promise<EvalLabListPresetsResult>;
  abstract getPreset(
    scope: CapabilityScope,
    input: EvalLabGetPresetInput,
  ): Promise<EvalLabGetPresetResult>;
  abstract listSuites(scope: CapabilityScope): Promise<EvalLabListSuitesResult>;
  abstract getSuite(
    scope: CapabilityScope,
    input: EvalLabGetSuiteInput,
  ): Promise<EvalLabGetSuiteResult>;
  abstract createSuite(
    scope: CapabilityScope,
    input: EvalLabCreateSuiteInput,
  ): Promise<EvalLabCreateSuiteResult>;
  abstract forkPreset(
    scope: CapabilityScope,
    input: EvalLabForkPresetInput,
  ): Promise<EvalLabCreateSuiteResult>;
  abstract createSuiteVersion(
    scope: CapabilityScope,
    input: EvalLabCreateSuiteVersionInput,
  ): Promise<EvalLabCreateSuiteVersionResult>;
  abstract importSuite(
    scope: CapabilityScope,
    input: EvalLabImportSuiteInput,
  ): Promise<EvalLabCreateSuiteResult>;
  abstract exportSuite(
    scope: CapabilityScope,
    input: EvalLabExportSuiteInput,
  ): Promise<EvalLabExportSuiteResult>;
  abstract listRunners(scope: CapabilityScope): Promise<EvalLabListRunnersResult>;
  abstract listRunnerModels(
    scope: CapabilityScope,
    input: EvalLabListRunnerModelsInput,
  ): Promise<EvalLabListRunnerModelsResult>;
  abstract listVariants(
    scope: CapabilityScope,
    input: EvalLabListVariantsInput,
  ): Promise<EvalLabListVariantsResult>;
  abstract getVariant(
    scope: CapabilityScope,
    input: EvalLabGetVariantInput,
  ): Promise<EvalLabGetVariantResult>;
  abstract diffVariant(
    scope: CapabilityScope,
    input: EvalLabDiffVariantInput,
  ): Promise<EvalLabDiffVariantResult>;
  abstract createVariant(
    scope: CapabilityScope,
    input: EvalLabCreateVariantInput,
  ): Promise<EvalLabCreateVariantResult>;
  abstract createExperiment(
    scope: CapabilityScope,
    input: EvalLabCreateExperimentInput,
  ): Promise<EvalLabCreateExperimentResult>;
  abstract addParticipant(
    scope: CapabilityScope,
    input: EvalLabAddParticipantInput,
  ): Promise<EvalLabParticipantMutationResult>;
  abstract updateParticipant(
    scope: CapabilityScope,
    input: EvalLabUpdateParticipantInput,
  ): Promise<EvalLabParticipantMutationResult>;
  abstract removeParticipant(
    scope: CapabilityScope,
    input: EvalLabRemoveParticipantInput,
  ): Promise<EvalLabParticipantMutationResult>;
  abstract startExperiment(
    scope: CapabilityScope,
    input: EvalLabStartExperimentInput,
  ): Promise<EvalLabStartExperimentResult>;
  abstract rerunExperiment(
    scope: CapabilityScope,
    input: EvalLabRerunExperimentInput,
  ): Promise<EvalLabStartExperimentResult>;
  abstract runParticipant(
    scope: CapabilityScope,
    input: EvalLabRunParticipantInput,
  ): Promise<EvalLabRunParticipantResult>;
  abstract retryTrial(
    scope: CapabilityScope,
    input: EvalLabRetryTrialInput,
  ): Promise<EvalLabRetryTrialResult>;
  abstract cancelParticipant(
    scope: CapabilityScope,
    input: EvalLabRunParticipantInput,
  ): Promise<EvalLabRunParticipantResult>;
  abstract getExperiment(
    scope: CapabilityScope,
    input: EvalLabGetExperimentInput,
  ): Promise<EvalLabGetExperimentResult>;
  abstract waitExperiment(
    scope: CapabilityScope,
    input: EvalLabWaitExperimentInput,
  ): Promise<EvalLabWaitExperimentResult>;
  abstract compareVariants(
    scope: CapabilityScope,
    input: EvalLabCompareVariantsInput,
  ): Promise<EvalLabCompareVariantsResult>;
  abstract getTrialTrace(
    scope: CapabilityScope,
    input: EvalLabGetTrialTraceInput,
  ): Promise<EvalLabGetTrialTraceResult>;
  abstract gradeTrial(
    scope: CapabilityScope,
    input: EvalLabGradeTrialInput,
  ): Promise<EvalLabGradeTrialResult>;
  abstract setVerdict(
    scope: CapabilityScope,
    input: EvalLabSetVerdictInput,
  ): Promise<EvalLabSetVerdictResult>;
  abstract cancelExperiment(
    scope: CapabilityScope,
    input: EvalLabCancelExperimentInput,
  ): Promise<EvalLabCancelExperimentResult>;
  abstract listExperiments(
    scope: CapabilityScope,
    input: EvalLabListExperimentsInput,
  ): Promise<EvalLabListExperimentsResult>;
  abstract promoteVariant(
    scope: CapabilityScope,
    input: EvalLabPromoteVariantInput,
  ): Promise<EvalLabPromoteVariantResult>;
}
