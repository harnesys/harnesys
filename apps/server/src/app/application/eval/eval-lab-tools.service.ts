import { Injectable } from '@harnesys/brix';
import type * as EvalLab from 'harnesys';
import { EvalLabToolsPort } from 'harnesys';
import { listRunnerModelsOp, listRunnersOp } from './eval-lab-tools.discovery-ops.ts';
import {
  createExperimentOp,
  rerunExperimentOp,
  startExperimentOp,
} from './eval-lab-tools.experiment-ops.ts';
import {
  addParticipantOp,
  cancelParticipantOp,
  removeParticipantOp,
  retryTrialOp,
  runParticipantOp,
  updateParticipantOp,
} from './eval-lab-tools.participant-ops.ts';
import {
  cancelExperimentOp,
  compareVariantsOp,
  getExperimentOp,
  getTrialTraceOp,
  gradeTrialOp,
  listExperimentsOp,
  setVerdictOp,
  waitExperimentOp,
} from './eval-lab-tools.report-ops.ts';
import { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import {
  createSuiteOp,
  createSuiteVersionOp,
  exportSuiteOp,
  forkPresetOp,
  getPresetOp,
  getSuiteOp,
  importSuiteOp,
  listPresetsOp,
  listSuitesOp,
} from './eval-lab-tools.suite-ops.ts';
import {
  createVariantOp,
  diffVariantOp,
  getVariantOp,
  listVariantsOp,
  promoteVariantOp,
} from './eval-lab-tools.variant-ops.ts';

@Injectable()
export class EvalLabToolsService extends EvalLabToolsPort {
  constructor(private readonly ctx: EvalLabToolContext) {
    super();
  }

  override listPresets(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabListPresetsInput) {
    return listPresetsOp(this.ctx, scope, input);
  }

  override getPreset(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabGetPresetInput) {
    return getPresetOp(this.ctx, scope, input);
  }

  override listSuites(scope: EvalLab.CapabilityScope) {
    return listSuitesOp(this.ctx, scope);
  }

  override getSuite(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabGetSuiteInput) {
    return getSuiteOp(this.ctx, scope, input);
  }

  override createSuite(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabCreateSuiteInput) {
    return createSuiteOp(this.ctx, scope, input);
  }

  override forkPreset(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabForkPresetInput) {
    return forkPresetOp(this.ctx, scope, input);
  }

  override createSuiteVersion(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabCreateSuiteVersionInput,
  ) {
    return createSuiteVersionOp(this.ctx, scope, input);
  }

  override importSuite(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabImportSuiteInput) {
    return importSuiteOp(this.ctx, scope, input);
  }

  override exportSuite(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabExportSuiteInput) {
    return exportSuiteOp(this.ctx, scope, input);
  }

  override listRunners(scope: EvalLab.CapabilityScope) {
    return listRunnersOp(this.ctx, scope);
  }

  override listRunnerModels(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabListRunnerModelsInput,
  ) {
    return listRunnerModelsOp(this.ctx, scope, input);
  }

  override listVariants(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabListVariantsInput) {
    return listVariantsOp(this.ctx, scope, input);
  }

  override getVariant(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabGetVariantInput) {
    return getVariantOp(this.ctx, scope, input);
  }

  override diffVariant(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabDiffVariantInput) {
    return diffVariantOp(this.ctx, scope, input);
  }

  override createVariant(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabCreateVariantInput) {
    return createVariantOp(this.ctx, scope, input);
  }

  override createExperiment(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabCreateExperimentInput,
  ) {
    return createExperimentOp(this.ctx, scope, input);
  }

  override addParticipant(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabAddParticipantInput,
  ) {
    return addParticipantOp(this.ctx, scope, input);
  }

  override updateParticipant(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabUpdateParticipantInput,
  ) {
    return updateParticipantOp(this.ctx, scope, input);
  }

  override removeParticipant(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabRemoveParticipantInput,
  ) {
    return removeParticipantOp(this.ctx, scope, input);
  }

  override startExperiment(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabStartExperimentInput,
  ) {
    return startExperimentOp(this.ctx, scope, input);
  }

  override rerunExperiment(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabRerunExperimentInput,
  ) {
    return rerunExperimentOp(this.ctx, scope, input);
  }

  override runParticipant(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabRunParticipantInput,
  ) {
    return runParticipantOp(this.ctx, scope, input);
  }

  override retryTrial(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabRetryTrialInput) {
    return retryTrialOp(this.ctx, scope, input);
  }

  override cancelParticipant(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabRunParticipantInput,
  ) {
    return cancelParticipantOp(this.ctx, scope, input);
  }

  override getExperiment(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabGetExperimentInput) {
    return getExperimentOp(this.ctx, scope, input);
  }

  override waitExperiment(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabWaitExperimentInput,
  ) {
    return waitExperimentOp(this.ctx, scope, input);
  }

  override compareVariants(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabCompareVariantsInput,
  ) {
    return compareVariantsOp(this.ctx, scope, input);
  }

  override getTrialTrace(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabGetTrialTraceInput) {
    return getTrialTraceOp(this.ctx, scope, input);
  }

  override gradeTrial(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabGradeTrialInput) {
    return gradeTrialOp(this.ctx, scope, input);
  }

  override setVerdict(scope: EvalLab.CapabilityScope, input: EvalLab.EvalLabSetVerdictInput) {
    return setVerdictOp(this.ctx, scope, input);
  }

  override cancelExperiment(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabCancelExperimentInput,
  ) {
    return cancelExperimentOp(this.ctx, scope, input);
  }

  override listExperiments(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabListExperimentsInput,
  ) {
    return listExperimentsOp(this.ctx, scope, input);
  }

  override promoteVariant(
    scope: EvalLab.CapabilityScope,
    input: EvalLab.EvalLabPromoteVariantInput,
  ) {
    return promoteVariantOp(this.ctx, scope, input);
  }
}
