import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@harnesys/brix';
import type {
  CreateIssueLabelBody,
  CreateIssueLabelResponse,
  ListIssueLabelsResponse,
  UpdateIssueLabelBody,
} from '@harnesys/contracts';
import { CreateIssueLabelBodySchema, UpdateIssueLabelBodySchema } from '@harnesys/contracts';
import { CreateIssueLabelUseCase } from '../../application/issues/create-issue-label.use-case.ts';
import { DeleteIssueLabelUseCase } from '../../application/issues/delete-issue-label.use-case.ts';
import { ListIssueLabelsUseCase } from '../../application/issues/list-issue-labels.use-case.ts';
import { UpdateIssueLabelUseCase } from '../../application/issues/update-issue-label.use-case.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/labels')
export class LabelsController {
  constructor(
    private readonly listLabels: ListIssueLabelsUseCase,
    private readonly createLabel: CreateIssueLabelUseCase,
    private readonly updateLabel: UpdateIssueLabelUseCase,
    private readonly deleteLabel: DeleteIssueLabelUseCase,
  ) {}

  @Get()
  list(@Param('orgId') orgId: string): Promise<ListIssueLabelsResponse> {
    return this.listLabels.execute(orgId);
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @Body(CreateIssueLabelBodySchema) body: CreateIssueLabelBody,
  ): Promise<CreateIssueLabelResponse> {
    return this.createLabel.execute({ orgId, body });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':labelId')
  update(
    @Param('orgId') orgId: string,
    @Param('labelId') labelId: string,
    @Body(UpdateIssueLabelBodySchema) body: UpdateIssueLabelBody,
  ): Promise<ListIssueLabelsResponse> {
    return this.updateLabel.execute({ orgId, labelId, body });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':labelId')
  @HttpCode(204)
  async delete(@Param('orgId') orgId: string, @Param('labelId') labelId: string): Promise<void> {
    await this.deleteLabel.execute({ orgId, labelId });
  }
}
