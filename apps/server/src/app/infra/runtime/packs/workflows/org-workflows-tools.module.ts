import { Injectable, Module } from '@harnesys/brix';
import { ControlWorkflowRunUseCase } from '../../../../application/workflows/control/control-workflow-run.use-case.ts';
import { RetryWorkflowRunUseCase } from '../../../../application/workflows/control/retry-workflow-run.use-case.ts';
import { RetryWorkflowStepUseCase } from '../../../../application/workflows/control/retry-workflow-step.use-case.ts';
import { CreateWorkflowUseCase } from '../../../../application/workflows/definitions/create-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../../../application/workflows/definitions/export-workflow.use-case.ts';
import { GetWorkflowUseCase } from '../../../../application/workflows/definitions/get-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../../../application/workflows/definitions/import-workflow.use-case.ts';
import { ListWorkflowsUseCase } from '../../../../application/workflows/definitions/list-workflows.use-case.ts';
import { SetWorkflowArchiveUseCase } from '../../../../application/workflows/definitions/set-workflow-archive.use-case.ts';
import { UpdateWorkflowUseCase } from '../../../../application/workflows/definitions/update-workflow.use-case.ts';
import { WorkflowDefinitionsUseCaseModule } from '../../../../application/workflows/definitions/workflow-definitions.use-case.module.ts';
import { GetWorkflowRunUseCase } from '../../../../application/workflows/runs/get-workflow-run.use-case.ts';
import { WorkflowRunLauncher } from '../../../../application/workflows/runs/workflow-run-launcher.ts';
import { InstantiateWorkflowTemplateUseCase } from '../../../../application/workflows/templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../../../../application/workflows/templates/list-workflow-templates.use-case.ts';
import { GetWorkflowVersionUseCase } from '../../../../application/workflows/versions/get-workflow-version.use-case.ts';
import { PublishWorkflowUseCase } from '../../../../application/workflows/versions/publish-workflow.use-case.ts';
import { ActorDirectoryPort } from '../../../../domain/actor/actor-directory.port.ts';
import { OrgAudit } from '../../../../domain/fleet/org-audit.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowEventRepositoryPort } from '../../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowRunRepositoryPort } from '../../../../domain/workflow/run/workflow-run-repository.port.ts';
import { ActorModule } from '../../../actor/actor.module.ts';
import { FleetHubModule } from '../../../fleet-hub/fleet-hub.module.ts';
import { WorkflowDefinitionsInfraModule } from '../../../workflows/definitions/workflow-definitions.module.ts';
import { WorkflowRuntimeModule } from '../../../workflows/runtime/workflow-runtime.module.ts';
import { OrgWorkflowsPackPort } from './org-workflows.pack.port.ts';
import { OrgWorkflowsToolsProvider } from './org-workflows-tools.provider.ts';
import { WorkflowDefinitionArchivePort } from './workflow-definition-archive.port.ts';
import { WorkflowDefinitionArchiveSqlAdapter } from './workflow-definition-archive.sql.adapter.ts';

@Injectable()
class OrgWorkflowsPackFactoryDeps {
  constructor(
    readonly listWorkflows: ListWorkflowsUseCase,
    readonly getWorkflow: GetWorkflowUseCase,
    readonly getWorkflowVersion: GetWorkflowVersionUseCase,
    readonly createWorkflow: CreateWorkflowUseCase,
    readonly updateWorkflow: UpdateWorkflowUseCase,
    readonly publishWorkflow: PublishWorkflowUseCase,
    readonly exportWorkflow: ExportWorkflowUseCase,
    readonly importWorkflow: ImportWorkflowUseCase,
    readonly setArchive: SetWorkflowArchiveUseCase,
    readonly listTemplates: ListWorkflowTemplatesUseCase,
    readonly instantiateTemplate: InstantiateWorkflowTemplateUseCase,
    readonly archive: WorkflowDefinitionArchivePort,
    readonly launch: WorkflowRunLauncher,
    readonly getRun: GetWorkflowRunUseCase,
    readonly controlRun: ControlWorkflowRunUseCase,
    readonly retryRun: RetryWorkflowRunUseCase,
    readonly retryStep: RetryWorkflowStepUseCase,
    readonly events: WorkflowEventRepositoryPort,
    readonly runs: WorkflowRunRepositoryPort,
    readonly actors: ActorDirectoryPort,
    readonly audit: OrgAudit,
    readonly definitionEvents: WorkflowDefinitionEventsPort,
  ) {}
}

@Module({
  imports: [
    ActorModule,
    FleetHubModule,
    WorkflowDefinitionsInfraModule,
    WorkflowDefinitionsUseCaseModule,
    WorkflowRuntimeModule,
  ],
  providers: [
    {
      provide: WorkflowDefinitionArchivePort,
      useClass: WorkflowDefinitionArchiveSqlAdapter,
    },
    OrgWorkflowsPackFactoryDeps,
    {
      provide: OrgWorkflowsPackPort,
      useFactory: (deps: OrgWorkflowsPackFactoryDeps) =>
        new OrgWorkflowsPackPort({
          definitions: {
            list: deps.listWorkflows,
            get: deps.getWorkflow,
            getVersion: deps.getWorkflowVersion,
            create: deps.createWorkflow,
            update: deps.updateWorkflow,
            publish: deps.publishWorkflow,
            export: deps.exportWorkflow,
            import: deps.importWorkflow,
            setArchive: deps.setArchive,
          },
          templates: { list: deps.listTemplates, instantiate: deps.instantiateTemplate },
          archive: deps.archive,
          runs: {
            launch: deps.launch,
            get: deps.getRun,
            control: deps.controlRun,
            retryRun: deps.retryRun,
            retryStep: deps.retryStep,
            events: deps.events,
            repo: deps.runs,
          },
          actors: deps.actors,
          audit: deps.audit,
          events: deps.definitionEvents,
        }),
      inject: [OrgWorkflowsPackFactoryDeps],
    },
    OrgWorkflowsToolsProvider,
  ],
  exports: [OrgWorkflowsPackPort, WorkflowDefinitionArchivePort, OrgWorkflowsToolsProvider],
})
export class OrgWorkflowsToolsModule {}
