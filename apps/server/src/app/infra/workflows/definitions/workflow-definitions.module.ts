import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../../../application/actors/actor.use-case.module.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import {
  BundledWorkflowTemplatesPort,
  WorkflowTemplateRepositoryPort,
} from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import { BundledWorkflowTemplatesLoader } from './bundled-workflow-templates.loader.ts';
import { CoreWorkflowSpecValidator } from './core-workflow-spec.validator.ts';
import { InProcessWorkflowDefinitionEvents } from './in-process-workflow-definition-events.ts';
import { StructuralWorkflowSpecValidator } from './structural-workflow-spec.validator.ts';
import { WorkflowActorAdapter } from './workflow-actor.adapter.ts';
import { WorkflowDefinitionSqlAdapter } from './workflow-definition.sql.adapter.ts';
import { WorkflowTemplateSqlAdapter } from './workflow-template.sql.adapter.ts';

@Module({
  global: true,
  imports: [ActorUseCaseModule],
  providers: [
    StructuralWorkflowSpecValidator,
    CoreWorkflowSpecValidator,
    { provide: WorkflowSpecValidatorPort, useClass: CoreWorkflowSpecValidator },
    BundledWorkflowTemplatesLoader,
    { provide: BundledWorkflowTemplatesPort, useClass: BundledWorkflowTemplatesLoader },
    WorkflowActorAdapter,
    { provide: WorkflowActorRefPort, useClass: WorkflowActorAdapter },
    { provide: WorkflowDefinitionEventsPort, useClass: InProcessWorkflowDefinitionEvents },
    WorkflowDefinitionSqlAdapter,
    { provide: WorkflowDefinitionRepositoryPort, useClass: WorkflowDefinitionSqlAdapter },
    WorkflowTemplateSqlAdapter,
    { provide: WorkflowTemplateRepositoryPort, useClass: WorkflowTemplateSqlAdapter },
  ],
  exports: [
    WorkflowSpecValidatorPort,
    BundledWorkflowTemplatesPort,
    WorkflowActorRefPort,
    WorkflowDefinitionEventsPort,
    WorkflowDefinitionRepositoryPort,
    WorkflowTemplateRepositoryPort,
  ],
})
export class WorkflowDefinitionsInfraModule {}
