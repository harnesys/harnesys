import { Module } from '@harnesys/brix';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { BundledWorkflowTemplatesPort } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import { BundledWorkflowTemplatesLoader } from './bundled-workflow-templates.loader.ts';
import { StructuralWorkflowSpecValidator } from './structural-workflow-spec.validator.ts';
import { WorkflowActorAdapter } from './workflow-actor.adapter.ts';

/**
 * Workflow definitions infrastructure.
 *
 * TODO(after G2): bind WorkflowDefinitionRepositoryPort and
 * WorkflowTemplateRepositoryPort to the SQL adapters generated from the
 * workflow_definitions/workflow_versions/workflow_templates tables.
 */
@Module({
  global: true,
  providers: [
    StructuralWorkflowSpecValidator,
    { provide: WorkflowSpecValidatorPort, useClass: StructuralWorkflowSpecValidator },
    BundledWorkflowTemplatesLoader,
    { provide: BundledWorkflowTemplatesPort, useClass: BundledWorkflowTemplatesLoader },
    WorkflowActorAdapter,
    { provide: WorkflowActorRefPort, useClass: WorkflowActorAdapter },
  ],
  exports: [WorkflowSpecValidatorPort, BundledWorkflowTemplatesPort, WorkflowActorRefPort],
})
export class WorkflowDefinitionsInfraModule {}
