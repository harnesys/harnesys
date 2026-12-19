import { Module } from '@harnesys/brix';
import { EvalUseCaseModule } from '../../application/eval/eval.use-case.module.ts';
import { ThreadUseCaseModule } from '../../application/threads/thread.use-case.module.ts';
import { EvalArtifactCollectorPort } from '../../domain/eval/eval-artifact.port.ts';
import { EvalArtifactRepositoryPort } from '../../domain/eval/eval-artifact-repository.port.ts';
import { EvalCheckerPort } from '../../domain/eval/eval-checker.port.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import { EvalJudgePort } from '../../domain/eval/eval-judge.port.ts';
import { EvalLabAgentOverlayPort } from '../../domain/eval/eval-lab-agent-overlay.port.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import { EvalScoreRepositoryPort } from '../../domain/eval/eval-score-repository.port.ts';
import { EvalScorecardRepositoryPort } from '../../domain/eval/eval-scorecard-repository.port.ts';
import { EvalSuiteRepositoryPort } from '../../domain/eval/eval-suite-repository.port.ts';
import { EvalWorkspacePort } from '../../domain/eval/eval-workspace.port.ts';
import { EventsWatchModule } from '../events-watch/events-watch.module.ts';
import { TextModule } from '../model-execution/text.module.ts';
import { ProviderModule } from '../provider/provider.module.ts';
import { SecretModule } from '../secret/secret.module.ts';
import { SkillsModule } from '../skills/skills.module.ts';
import { ToolchainModule } from '../toolchain/toolchain.module.ts';
import { CodexDriver } from './drivers/codex-driver.ts';
import { OpencodeDriver } from './drivers/opencode-driver.ts';
import { EvalArtifactStore } from './eval-artifact.store.ts';
import { EvalBenchStore } from './eval-bench.store.ts';
import { EvalEventHub } from './eval-event-hub.ts';
import { EvalLabAgentOverlay } from './eval-lab-agent-overlay.ts';
import { EvalRunnerRouter } from './eval-runner-router.adapter.ts';
import { EvalScoreStore } from './eval-score.store.ts';
import { EvalScorecardStore } from './eval-scorecard.store.ts';
import { EvalSuiteStore } from './eval-suite.store.ts';
import { EvalTempDirReaper } from './eval-temp-dir-reaper.ts';
import { EvalVariantStore } from './eval-variant.store.ts';
import { EXTERNAL_CLI_REGISTRY, ExternalCliRegistry } from './external-cli-registry.ts';
import { HarnessAgentRunner } from './harness-agent-runner.ts';
import { LlmEvalJudgeAdapter } from './llm-eval-judge.adapter.ts';
import { LocalEvalArtifactAdapter } from './local-eval-artifact.adapter.ts';
import { LocalEvalCheckerAdapter } from './local-eval-checker.adapter.ts';
import { LocalEvalWorkspaceAdapter } from './local-eval-workspace.adapter.ts';

@Module({
  global: true,
  imports: [
    ThreadUseCaseModule,
    EvalUseCaseModule,
    ProviderModule,
    SecretModule,
    SkillsModule,
    TextModule,
    ToolchainModule,
    EventsWatchModule,
  ],
  providers: [
    EvalBenchStore,
    { provide: EvalRepositoryPort, useClass: EvalBenchStore },
    EvalVariantStore,
    { provide: EvalVariantRepositoryPort, useClass: EvalVariantStore },
    EvalSuiteStore,
    { provide: EvalSuiteRepositoryPort, useClass: EvalSuiteStore },
    EvalScoreStore,
    { provide: EvalScoreRepositoryPort, useClass: EvalScoreStore },
    EvalScorecardStore,
    { provide: EvalScorecardRepositoryPort, useClass: EvalScorecardStore },
    EvalArtifactStore,
    { provide: EvalArtifactRepositoryPort, useClass: EvalArtifactStore },
    LocalEvalWorkspaceAdapter,
    { provide: EvalWorkspacePort, useClass: LocalEvalWorkspaceAdapter },
    LocalEvalArtifactAdapter,
    { provide: EvalArtifactCollectorPort, useClass: LocalEvalArtifactAdapter },
    LocalEvalCheckerAdapter,
    { provide: EvalCheckerPort, useClass: LocalEvalCheckerAdapter },
    LlmEvalJudgeAdapter,
    { provide: EvalJudgePort, useClass: LlmEvalJudgeAdapter },
    EvalLabAgentOverlay,
    {
      provide: EvalLabAgentOverlayPort,
      useFactory: (overlay: EvalLabAgentOverlay) => overlay,
      inject: [EvalLabAgentOverlay],
    },
    EvalEventHub,
    { provide: EvalEventHubPort, useClass: EvalEventHub },
    HarnessAgentRunner,
    {
      provide: EXTERNAL_CLI_REGISTRY,
      useFactory: () => new ExternalCliRegistry([new CodexDriver(), new OpencodeDriver()]),
    },
    EvalRunnerRouter,
    { provide: EvalRunnerPort, useClass: EvalRunnerRouter },
    EvalTempDirReaper,
  ],
  exports: [
    EvalRepositoryPort,
    EvalVariantRepositoryPort,
    EvalSuiteRepositoryPort,
    EvalScoreRepositoryPort,
    EvalScorecardRepositoryPort,
    EvalArtifactRepositoryPort,
    EvalWorkspacePort,
    EvalArtifactCollectorPort,
    EvalCheckerPort,
    EvalJudgePort,
    EvalLabAgentOverlayPort,
    EvalLabAgentOverlay,
    EvalRunnerPort,
    EvalEventHubPort,
    EvalSuiteStore,
    EvalScoreStore,
    EvalArtifactStore,
    LocalEvalWorkspaceAdapter,
    LocalEvalArtifactAdapter,
    LocalEvalCheckerAdapter,
    LlmEvalJudgeAdapter,
  ],
})
export class EvalInfraModule {}
