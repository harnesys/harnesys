import { Module } from '@harnesys/brix';
import { PluginsUseCaseModule } from '../plugins/plugins.use-case.module.ts';
import { SkillsUseCaseModule } from '../skills/skills.use-case.module.ts';
import { AgentUseCaseModule } from './agent.use-case.module.ts';
import { AgentBundleAnalysisService } from './agent-bundle-analysis.service.ts';
import { CreateAgentFromPresetUseCase } from './create-agent-from-preset.use-case.ts';
import { ExportAgentBundleUseCase } from './export-agent-bundle.use-case.ts';
import { ImportAgentBundleUseCase } from './import-agent-bundle.use-case.ts';

const useCases = [ExportAgentBundleUseCase, ImportAgentBundleUseCase, CreateAgentFromPresetUseCase];

@Module({
  imports: [AgentUseCaseModule, SkillsUseCaseModule, PluginsUseCaseModule],
  providers: [AgentBundleAnalysisService, ...useCases],
  exports: [AgentBundleAnalysisService, ...useCases],
})
export class AgentBundleUseCaseModule {}
