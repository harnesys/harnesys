import { Module } from '@harnesys/brix';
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
    {
      provide: OrgWorkflowsPackPort,
      useFactory: (
        listWorkflows: ListWorkflowsUseCase,
        getWorkflow: GetWorkflowUseCase,
        getWorkflowVersion: GetWorkflowVersionUseCase,
        createWorkflow: CreateWorkflowUseCase,
        updateWorkflow: UpdateWorkflowUseCase,
        publishWorkflow: PublishWorkflowUseCase,
        exportWorkflow: ExportWorkflowUseCase,
        importWorkflow: ImportWorkflowUseCase,
        setArchive: SetWorkflowArchiveUseCase,
        listTemplates: ListWorkflowTemplatesUseCase,
        instantiateTemplate: InstantiateWorkflowTemplateUseCase,
        archive: WorkflowDefinitionArchivePort,
        launch: WorkflowRunLauncher,
        getRun: GetWorkflowRunUseCase,
        controlRun: ControlWorkflowRunUseCase,
        retryRun: RetryWorkflowRunUseCase,
        retryStep: RetryWorkflowStepUseCase,
        events: WorkflowEventRepositoryPort,
        runs: WorkflowRunRepositoryPort,
        actors: ActorDirectoryPort,
        audit: OrgAudit,
        definitionEvents: WorkflowDefinitionEventsPort,
      ) =>
        new OrgWorkflowsPackPort({
          definitions: {
            list: listWorkflows,
            get: getWorkflow,
            getVersion: getWorkflowVersion,
            create: createWorkflow,
            update: updateWorkflow,
            publish: publishWorkflow,
            export: exportWorkflow,
            import: importWorkflow,
            setArchive,
          },
          templates: { list: listTemplates, instantiate: instantiateTemplate },
          archive,
          runs: {
            launch,
            get: getRun,
            control: controlRun,
            retryRun,
            retryStep,
            events,
            repo: runs,
          },
          actors,
          audit,
          events: definitionEvents,
        }),
      inject: [
        ListWorkflowsUseCase,
        GetWorkflowUseCase,
        GetWorkflowVersionUseCase,
        CreateWorkflowUseCase,
        UpdateWorkflowUseCase,
        PublishWorkflowUseCase,
        ExportWorkflowUseCase,
        ImportWorkflowUseCase,
        SetWorkflowArchiveUseCase,
        ListWorkflowTemplatesUseCase,
        InstantiateWorkflowTemplateUseCase,
        WorkflowDefinitionArchivePort,
        WorkflowRunLauncher,
        GetWorkflowRunUseCase,
        ControlWorkflowRunUseCase,
        RetryWorkflowRunUseCase,
        RetryWorkflowStepUseCase,
        WorkflowEventRepositoryPort,
        WorkflowRunRepositoryPort,
        ActorDirectoryPort,
        OrgAudit,
        WorkflowDefinitionEventsPort,
      ],
    },
    OrgWorkflowsToolsProvider,
  ],
  exports: [OrgWorkflowsPackPort, WorkflowDefinitionArchivePort, OrgWorkflowsToolsProvider],
})
export class OrgWorkflowsToolsModule {}
