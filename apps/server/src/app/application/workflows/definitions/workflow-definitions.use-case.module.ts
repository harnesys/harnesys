import { Module } from '@harnesys/brix';
import { ThreadUseCaseModule } from '../../threads/thread.use-case.module.ts';
import { WorkflowArchiveCascadeService } from '../archive/workflow-archive-cascade.service.ts';
import { PermanentlyDeleteWorkflowRunUseCase } from '../control/permanently-delete-workflow-run.use-case.ts';
import { SetWorkflowRunArchiveUseCase } from '../control/set-workflow-run-archive.use-case.ts';
import { CreateWorkflowTemplateUseCase } from '../templates/create-workflow-template.use-case.ts';
import { InstantiateWorkflowTemplateUseCase } from '../templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../templates/list-workflow-templates.use-case.ts';
import { GetWorkflowVersionUseCase } from '../versions/get-workflow-version.use-case.ts';
import { ListWorkflowVersionsUseCase } from '../versions/list-workflow-versions.use-case.ts';
import { PublishWorkflowUseCase } from '../versions/publish-workflow.use-case.ts';
import { CreateWorkflowUseCase } from './create-workflow.use-case.ts';
import { DeleteWorkflowUseCase } from './delete-workflow.use-case.ts';
import { ExportWorkflowUseCase } from './export-workflow.use-case.ts';
import { GetWorkflowUseCase } from './get-workflow.use-case.ts';
import { ImportWorkflowUseCase } from './import-workflow.use-case.ts';
import { ListWorkflowsUseCase } from './list-workflows.use-case.ts';
import { PermanentlyDeleteWorkflowUseCase } from './permanently-delete-workflow.use-case.ts';
import { PreflightWorkflowUseCase } from './preflight-workflow.use-case.ts';
import { SetWorkflowArchiveUseCase } from './set-workflow-archive.use-case.ts';
import { UpdateWorkflowUseCase } from './update-workflow.use-case.ts';
import { ValidateWorkflowUseCase } from './validate-workflow.use-case.ts';

const useCases = [
  ListWorkflowsUseCase,
  GetWorkflowUseCase,
  CreateWorkflowUseCase,
  UpdateWorkflowUseCase,
  DeleteWorkflowUseCase,
  PermanentlyDeleteWorkflowUseCase,
  SetWorkflowArchiveUseCase,
  SetWorkflowRunArchiveUseCase,
  PermanentlyDeleteWorkflowRunUseCase,
  ListWorkflowVersionsUseCase,
  GetWorkflowVersionUseCase,
  PublishWorkflowUseCase,
  ValidateWorkflowUseCase,
  PreflightWorkflowUseCase,
  ExportWorkflowUseCase,
  ImportWorkflowUseCase,
  ListWorkflowTemplatesUseCase,
  CreateWorkflowTemplateUseCase,
  InstantiateWorkflowTemplateUseCase,
];

@Module({
  imports: [ThreadUseCaseModule],
  providers: [WorkflowArchiveCascadeService, ...useCases],
  exports: [WorkflowArchiveCascadeService, ...useCases],
})
export class WorkflowDefinitionsUseCaseModule {}
