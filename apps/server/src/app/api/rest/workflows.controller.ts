import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  ArchiveWorkflowResponse,
  CreateWorkflowBody,
  CreateWorkflowResponse,
  CreateWorkflowTemplateBody,
  CreateWorkflowTemplateResponse,
  GetWorkflowResponse,
  GetWorkflowVersionResponse,
  ImportWorkflowBody,
  ImportWorkflowResponse,
  InstantiateWorkflowTemplateBody,
  InstantiateWorkflowTemplateResponse,
  ListWorkflowsQuery,
  ListWorkflowsResponse,
  ListWorkflowTemplatesQuery,
  ListWorkflowTemplatesResponse,
  ListWorkflowVersionsResponse,
  PublishWorkflowBody,
  PublishWorkflowResponse,
  UpdateWorkflowBody,
  UpdateWorkflowResponse,
  ValidateWorkflowBody,
  ValidateWorkflowResponse,
  WorkflowExportDocument,
  WorkflowPreflightBody,
  WorkflowPreflightResponse,
} from '@harnesys/contracts';
import {
  CreateWorkflowBodySchema,
  CreateWorkflowTemplateBodySchema,
  ImportWorkflowBodySchema,
  InstantiateWorkflowTemplateBodySchema,
  ListWorkflowsQuerySchema,
  ListWorkflowTemplatesQuerySchema,
  PublishWorkflowBodySchema,
  UpdateWorkflowBodySchema,
  ValidateWorkflowBodySchema,
  WorkflowPreflightBodySchema,
} from '@harnesys/contracts';
import { CreateWorkflowUseCase } from '../../application/workflows/definitions/create-workflow.use-case.ts';
import { DeleteWorkflowUseCase } from '../../application/workflows/definitions/delete-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../application/workflows/definitions/export-workflow.use-case.ts';
import { GetWorkflowUseCase } from '../../application/workflows/definitions/get-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../application/workflows/definitions/import-workflow.use-case.ts';
import { ListWorkflowsUseCase } from '../../application/workflows/definitions/list-workflows.use-case.ts';
import { PermanentlyDeleteWorkflowUseCase } from '../../application/workflows/definitions/permanently-delete-workflow.use-case.ts';
import { PreflightWorkflowUseCase } from '../../application/workflows/definitions/preflight-workflow.use-case.ts';
import { SetWorkflowArchiveUseCase } from '../../application/workflows/definitions/set-workflow-archive.use-case.ts';
import { UpdateWorkflowUseCase } from '../../application/workflows/definitions/update-workflow.use-case.ts';
import { ValidateWorkflowUseCase } from '../../application/workflows/definitions/validate-workflow.use-case.ts';
import { CreateWorkflowTemplateUseCase } from '../../application/workflows/templates/create-workflow-template.use-case.ts';
import { InstantiateWorkflowTemplateUseCase } from '../../application/workflows/templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../../application/workflows/templates/list-workflow-templates.use-case.ts';
import { GetWorkflowVersionUseCase } from '../../application/workflows/versions/get-workflow-version.use-case.ts';
import { ListWorkflowVersionsUseCase } from '../../application/workflows/versions/list-workflow-versions.use-case.ts';
import { PublishWorkflowUseCase } from '../../application/workflows/versions/publish-workflow.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/workflows')
export class WorkflowsController {
  constructor(
    private readonly listWorkflows: ListWorkflowsUseCase,
    private readonly getWorkflow: GetWorkflowUseCase,
    private readonly createWorkflow: CreateWorkflowUseCase,
    private readonly updateWorkflow: UpdateWorkflowUseCase,
    private readonly deleteWorkflow: DeleteWorkflowUseCase,
    private readonly permanentlyDeleteWorkflow: PermanentlyDeleteWorkflowUseCase,
    private readonly setWorkflowArchive: SetWorkflowArchiveUseCase,
    private readonly listWorkflowVersions: ListWorkflowVersionsUseCase,
    private readonly getWorkflowVersion: GetWorkflowVersionUseCase,
    private readonly publishWorkflow: PublishWorkflowUseCase,
    private readonly validateWorkflow: ValidateWorkflowUseCase,
    private readonly preflightWorkflow: PreflightWorkflowUseCase,
    private readonly exportWorkflow: ExportWorkflowUseCase,
    private readonly importWorkflow: ImportWorkflowUseCase,
    private readonly listWorkflowTemplates: ListWorkflowTemplatesUseCase,
    private readonly createWorkflowTemplate: CreateWorkflowTemplateUseCase,
    private readonly instantiateWorkflowTemplate: InstantiateWorkflowTemplateUseCase,
  ) {}

  @Get('templates')
  async templates(
    @Param('orgId') orgId: string,
    @Query(ListWorkflowTemplatesQuerySchema) query: ListWorkflowTemplatesQuery,
  ): Promise<ListWorkflowTemplatesResponse> {
    const items = await this.listWorkflowTemplates.execute({ orgId, query });
    return { items };
  }

  @UseGuards(DeskWriteGuard)
  @Post('templates')
  @HttpCode(201)
  async createTemplate(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateWorkflowTemplateBodySchema) body: CreateWorkflowTemplateBody,
  ): Promise<CreateWorkflowTemplateResponse> {
    const template = await this.createWorkflowTemplate.execute({ orgId, principal, body });
    return { template };
  }

  @UseGuards(DeskWriteGuard)
  @Post('templates/:templateId/instantiate')
  @HttpCode(201)
  async instantiateTemplate(
    @Param('orgId') orgId: string,
    @Param('templateId') templateId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(InstantiateWorkflowTemplateBodySchema) body: InstantiateWorkflowTemplateBody,
  ): Promise<InstantiateWorkflowTemplateResponse> {
    const definition = await this.instantiateWorkflowTemplate.execute({
      orgId,
      templateId,
      principal,
      body,
    });
    return { definition };
  }

  @Post('validate')
  @HttpCode(200)
  validate(
    @Param('orgId') orgId: string,
    @Body(ValidateWorkflowBodySchema) body: ValidateWorkflowBody,
  ): Promise<ValidateWorkflowResponse> {
    return this.validateWorkflow.execute({ orgId, spec: body.spec, workflowId: body.workflowId });
  }

  @Post('preflight')
  @HttpCode(200)
  preflight(
    @Param('orgId') orgId: string,
    @Body(WorkflowPreflightBodySchema) body: WorkflowPreflightBody,
  ): Promise<WorkflowPreflightResponse> {
    return this.preflightWorkflow.execute({ orgId, body });
  }

  @UseGuards(DeskWriteGuard)
  @Post('import')
  @HttpCode(201)
  async import(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(ImportWorkflowBodySchema) body: ImportWorkflowBody,
  ): Promise<ImportWorkflowResponse> {
    const result = await this.importWorkflow.execute({ orgId, principal, body });
    return { definition: result.definition, idMapping: result.idMapping };
  }

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Query(ListWorkflowsQuerySchema) query: ListWorkflowsQuery,
  ): Promise<ListWorkflowsResponse> {
    const items = await this.listWorkflows.execute({ orgId, query });
    return { items };
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  async create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(CreateWorkflowBodySchema) body: CreateWorkflowBody,
  ): Promise<CreateWorkflowResponse> {
    const definition = await this.createWorkflow.execute({ orgId, principal, body });
    return { definition };
  }

  @Get(':workflowId/versions')
  async versions(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
  ): Promise<ListWorkflowVersionsResponse> {
    const items = await this.listWorkflowVersions.execute({ orgId, workflowId });
    return { items };
  }

  @Get(':workflowId/versions/:versionId')
  async version(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
    @Param('versionId') versionId: string,
  ): Promise<GetWorkflowVersionResponse> {
    const version = await this.getWorkflowVersion.execute({ orgId, workflowId, versionId });
    return { version };
  }

  @UseGuards(DeskWriteGuard)
  @Post(':workflowId/publish')
  @HttpCode(200)
  publish(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(PublishWorkflowBodySchema) body: PublishWorkflowBody,
  ): Promise<PublishWorkflowResponse> {
    return this.publishWorkflow.execute({ orgId, workflowId, principal, body });
  }

  @Get(':workflowId/export')
  export(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
  ): Promise<WorkflowExportDocument> {
    return this.exportWorkflow.execute({ orgId, workflowId });
  }

  @Get(':workflowId')
  async get(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
  ): Promise<GetWorkflowResponse> {
    const definition = await this.getWorkflow.execute({ orgId, workflowId });
    return { definition };
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':workflowId')
  async update(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(UpdateWorkflowBodySchema) body: UpdateWorkflowBody,
  ): Promise<UpdateWorkflowResponse> {
    const definition = await this.updateWorkflow.execute({
      orgId,
      workflowId,
      principal,
      body,
    });
    return { definition };
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':workflowId/archive')
  async archive(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<ArchiveWorkflowResponse> {
    return await this.setWorkflowArchive.executeWithDetails({
      orgId,
      workflowId,
      principal,
      archived: true,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':workflowId/unarchive')
  async unarchive(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<ArchiveWorkflowResponse> {
    return await this.setWorkflowArchive.executeWithDetails({
      orgId,
      workflowId,
      principal,
      archived: false,
    });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':workflowId/permanent')
  @HttpCode(204)
  async permanentRemove(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<void> {
    await this.permanentlyDeleteWorkflow.execute({ orgId, workflowId, principal });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':workflowId')
  @HttpCode(204)
  async remove(
    @Param('orgId') orgId: string,
    @Param('workflowId') workflowId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<void> {
    await this.deleteWorkflow.execute({ orgId, workflowId, principal });
  }
}
