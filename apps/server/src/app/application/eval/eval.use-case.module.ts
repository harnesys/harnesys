import { Module } from '@harnesys/brix';
import { AgentUseCaseModule } from '../agents/agent.use-case.module.ts';
import { SkillsUseCaseModule } from '../skills/skills.use-case.module.ts';
import { ThreadUseCaseModule } from '../threads/thread.use-case.module.ts';
import { AddEvalParticipantUseCase } from './add-eval-participant.use-case.ts';
import { CancelEvalBenchUseCase } from './cancel-eval-bench.use-case.ts';
import { CancelEvalParticipantUseCase } from './cancel-eval-participant.use-case.ts';
import { CompareEvalVariantsUseCase } from './compare-eval-variants.use-case.ts';
import { CreateEvalBenchUseCase } from './create-eval-bench.use-case.ts';
import { CreateEvalExperimentUseCase } from './create-eval-experiment.use-case.ts';
import { CreateEvalSuiteUseCase } from './create-eval-suite.use-case.ts';
import { CreateEvalSuiteVersionUseCase } from './create-eval-suite-version.use-case.ts';
import { CreateEvalVariantUseCase } from './create-eval-variant.use-case.ts';
import { DeleteEvalBenchUseCase } from './delete-eval-bench.use-case.ts';
import { DeleteEvalSuiteUseCase } from './delete-eval-suite.use-case.ts';
import { DeleteEvalVariantUseCase } from './delete-eval-variant.use-case.ts';
import { DiffEvalVariantUseCase } from './diff-eval-variant.use-case.ts';
import { DuplicateEvalBenchUseCase } from './duplicate-eval-bench.use-case.ts';
import { DuplicateEvalSuiteUseCase } from './duplicate-eval-suite.use-case.ts';
import { EvalExperimentDispatcher } from './eval-experiment.dispatcher.ts';
import { EvalGradingService } from './eval-grading.service.ts';
import { EvalLabPrincipalResolver } from './eval-lab-principal.resolver.ts';
import { EvalLabToolsProvider } from './eval-lab-tools.provider.ts';
import { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import { EvalLabToolsService } from './eval-lab-tools.service.ts';
import { EvalRunCoordinator } from './eval-run-coordinator.ts';
import { EvalThreadLifecycleService } from './eval-thread-lifecycle.service.ts';
import { EvalTrialLifecycleService } from './eval-trial-lifecycle.service.ts';
import { EvalVariantAgentMaterializer } from './eval-variant-agent.materializer.ts';
import { ExportEvalResultUseCase } from './export-eval-result.use-case.ts';
import { ExportEvalSuiteUseCase } from './export-eval-suite.use-case.ts';
import { ForkEvalPresetUseCase } from './fork-eval-preset.use-case.ts';
import { GetEvalBenchUseCase } from './get-eval-bench.use-case.ts';
import { GetEvalExperimentReportUseCase } from './get-eval-experiment-report.use-case.ts';
import { GetEvalPresetUseCase } from './get-eval-preset.use-case.ts';
import { GetEvalScorecardUseCase } from './get-eval-scorecard.use-case.ts';
import { GetEvalSuiteUseCase } from './get-eval-suite.use-case.ts';
import { GetEvalTrialScoresUseCase } from './get-eval-trial-scores.use-case.ts';
import { GetEvalTrialTraceUseCase } from './get-eval-trial-trace.use-case.ts';
import { GetEvalVariantUseCase } from './get-eval-variant.use-case.ts';
import { GradeEvalTrialUseCase } from './grade-eval-trial.use-case.ts';
import { ImportEvalSuiteUseCase } from './import-eval-suite.use-case.ts';
import { ListEvalBenchesUseCase } from './list-eval-benches.use-case.ts';
import { ListEvalPresetsUseCase } from './list-eval-presets.use-case.ts';
import {
  ListEvalRunnerModelsUseCase,
  ListEvalRunnersUseCase,
} from './list-eval-runners.use-case.ts';
import { ListEvalScorecardsUseCase } from './list-eval-scorecards.use-case.ts';
import { ListEvalSuitesUseCase } from './list-eval-suites.use-case.ts';
import { ListEvalVariantPromotionsUseCase } from './list-eval-variant-promotions.use-case.ts';
import { ListEvalVariantsUseCase } from './list-eval-variants.use-case.ts';
import { PromoteEvalVariantUseCase } from './promote-eval-variant.use-case.ts';
import { PublishEvalScorecardUseCase } from './publish-eval-scorecard.use-case.ts';
import { RecordHumanEvalScoreUseCase } from './record-human-eval-score.use-case.ts';
import { RecoverEvalRunsService } from './recover-eval-runs.service.ts';
import { RemoveEvalParticipantUseCase } from './remove-eval-participant.use-case.ts';
import { ResetEvalBenchUseCase } from './reset-eval-bench.use-case.ts';
import { RetryEvalTrialUseCase } from './retry-eval-trial.use-case.ts';
import { RunEvalParticipantUseCase } from './run-eval-participant.use-case.ts';
import { SetEvalArchiveUseCase } from './set-eval-archive.use-case.ts';
import { SetEvalVerdictUseCase } from './set-eval-verdict.use-case.ts';
import { StartEvalBenchUseCase } from './start-eval-bench.use-case.ts';
import { StreamEvalBenchChangesUseCase } from './stream-eval-bench-changes.use-case.ts';
import { StreamEvalEventsUseCase } from './stream-eval-events.use-case.ts';
import { UpdateEvalBenchUseCase } from './update-eval-bench.use-case.ts';
import { UpdateEvalParticipantUseCase } from './update-eval-participant.use-case.ts';

const useCases = [
  CreateEvalBenchUseCase,
  ListEvalBenchesUseCase,
  GetEvalBenchUseCase,
  GetEvalExperimentReportUseCase,
  CompareEvalVariantsUseCase,
  GetEvalTrialTraceUseCase,
  AddEvalParticipantUseCase,
  RemoveEvalParticipantUseCase,
  ResetEvalBenchUseCase,
  UpdateEvalBenchUseCase,
  UpdateEvalParticipantUseCase,
  StartEvalBenchUseCase,
  RunEvalParticipantUseCase,
  RetryEvalTrialUseCase,
  CancelEvalParticipantUseCase,
  CancelEvalBenchUseCase,
  SetEvalVerdictUseCase,
  SetEvalArchiveUseCase,
  DeleteEvalBenchUseCase,
  DuplicateEvalBenchUseCase,
  ExportEvalResultUseCase,
  ListEvalRunnersUseCase,
  ListEvalRunnerModelsUseCase,
  StreamEvalBenchChangesUseCase,
  StreamEvalEventsUseCase,
  CreateEvalVariantUseCase,
  ListEvalVariantsUseCase,
  ListEvalVariantPromotionsUseCase,
  GetEvalVariantUseCase,
  DeleteEvalVariantUseCase,
  DiffEvalVariantUseCase,
  PromoteEvalVariantUseCase,
  CreateEvalExperimentUseCase,
  ListEvalPresetsUseCase,
  GetEvalPresetUseCase,
  ListEvalSuitesUseCase,
  GetEvalSuiteUseCase,
  CreateEvalSuiteUseCase,
  CreateEvalSuiteVersionUseCase,
  ForkEvalPresetUseCase,
  DuplicateEvalSuiteUseCase,
  ImportEvalSuiteUseCase,
  ExportEvalSuiteUseCase,
  DeleteEvalSuiteUseCase,
  GradeEvalTrialUseCase,
  RecordHumanEvalScoreUseCase,
  GetEvalTrialScoresUseCase,
  PublishEvalScorecardUseCase,
  ListEvalScorecardsUseCase,
  GetEvalScorecardUseCase,
];

const providers = [
  EvalGradingService,
  EvalTrialLifecycleService,
  EvalRunCoordinator,
  EvalThreadLifecycleService,
  EvalExperimentDispatcher,
  EvalVariantAgentMaterializer,
  EvalLabPrincipalResolver,
  EvalLabToolContext,
  EvalLabToolsService,
  EvalLabToolsProvider,
  RecoverEvalRunsService,
  ...useCases,
];

@Module({
  imports: [AgentUseCaseModule, SkillsUseCaseModule, ThreadUseCaseModule],
  providers,
  exports: providers,
})
export class EvalUseCaseModule {}
