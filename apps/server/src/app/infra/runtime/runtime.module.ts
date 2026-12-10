import { Module } from '@harnesys/brix';
import { SignalStorePort, SignalWakePort } from 'harnesys';
import { AddonsApplicationModule } from '../../application/addons/addons-application.module.ts';
import { AgentUseCaseModule } from '../../application/agents/agent.use-case.module.ts';
import { ApprovalUseCaseModule } from '../../application/approvals/approval.use-case.module.ts';
import { BrowserLoginUseCaseModule } from '../../application/browser-login/browser-login.use-case.module.ts';
import { ThreadUseCaseModule } from '../../application/threads/thread.use-case.module.ts';
import { PlanEventsPort } from '../../domain/plan/plan-events.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { RunLifecycleReaderPort } from '../../domain/thread/run-lifecycle-reader.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { WaitTickerGatePort } from '../../domain/thread/wait-ticker-gate.port.ts';
import { ActorModule } from '../actor/actor.module.ts';
import { AddonCatalogModule } from '../addons/catalog/catalog.module.ts';
import { AgentModule } from '../agent/agent.module.ts';
import { AgentChangeModule } from '../agent/agent-change.module.ts';
import { HookRunModule } from '../agent/hook-run.module.ts';
import { ApprovalModule } from '../approvals/approval.module.ts';
import { BrowserModule } from '../browser/browser.module.ts';
import { DepartmentModule } from '../department/department.module.ts';
import { DeskModule } from '../desk/desk.module.ts';
import { FileAccessModule } from '../file-access/file-access.module.ts';
import { FleetHubModule } from '../fleet-hub/fleet-hub.module.ts';
import { IssueInfraModule } from '../issues/issue.module.ts';
import { KnowledgeModule } from '../knowledge/knowledge.module.ts';
import { LspModule } from '../lsp/lsp.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { McpModule } from '../mcp/mcp.module.ts';
import { ModePresetsModule } from '../mode-presets/mode-presets.module.ts';
import { SignalStoreAdapter } from '../org-sqlite/signal-store.adapter.ts';
import { PlanModule } from '../plan/plan.module.ts';
import { PluginsModule } from '../plugins/plugins.module.ts';
import { PresenceModule } from '../presence/presence.module.ts';
import { WorkspaceContainerModule } from '../process-runtime/workspace-container.module.ts';
import { ProviderModule } from '../provider/provider.module.ts';
import { SecretModule } from '../secret/secret.module.ts';
import { SkillsModule } from '../skills/skills.module.ts';
import { SourceModule } from '../source/source.module.ts';
import { TerminalModule } from '../terminal/terminal.module.ts';
import { ThreadModule } from '../thread/thread.module.ts';
import { LocalExecutorAdapter } from './local-executor.adapter.ts';
import { OrgAdminToolsModule } from './packs/org-admin-tools.module.ts';
import { OrgDirectoryPort } from './packs/org-directory.port.ts';
import { SignalModule } from './packs/signal.module.ts';
import { ThreadAuthoringProvider } from './packs/thread-authoring.provider.ts';
import { RunLifecycleReaderAdapter } from './run-lifecycle-reader.adapter.ts';
import { SignalWakeAdapter } from './signal-wake.adapter.ts';
import { WaitTickerGateAdapter } from './wait-ticker-gate.adapter.ts';

@Module({
  global: true,
  imports: [
    MachineHomeModule,
    PluginsModule,
    SkillsModule,
    ThreadModule,
    AgentModule,
    AgentChangeModule,
    AgentUseCaseModule,
    AddonsApplicationModule,
    ApprovalUseCaseModule,
    ActorModule,
    DepartmentModule,
    HookRunModule,
    ModePresetsModule,
    ThreadUseCaseModule,
    SourceModule,
    ProviderModule,
    SecretModule,
    ApprovalModule,
    FileAccessModule,
    PlanModule,
    DeskModule,
    TerminalModule,
    AddonCatalogModule,
    KnowledgeModule,
    LspModule,
    McpModule,
    IssueInfraModule,
    SignalModule,
    WorkspaceContainerModule,
    FleetHubModule,
    BrowserModule,
    BrowserLoginUseCaseModule,
    OrgAdminToolsModule,
    PresenceModule,
  ],
  providers: [
    OrgDirectoryPort,
    ThreadAuthoringProvider,
    { provide: WaitTickerGatePort, useClass: WaitTickerGateAdapter },
    { provide: LocalExecutorPort, useClass: LocalExecutorAdapter },
    { provide: SignalWakePort, useClass: SignalWakeAdapter },
    { provide: SignalStorePort, useClass: SignalStoreAdapter },
    { provide: RunLifecycleReaderPort, useClass: RunLifecycleReaderAdapter },
  ],
  exports: [
    LocalExecutorPort,
    OrgDirectoryPort,
    SignalWakePort,
    SignalStorePort,
    RunLifecycleReaderPort,
    PlanEventsPort,
    ThreadEventsPort,
    WaitTickerGatePort,
  ],
})
export class RuntimeModule {}
