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
  CreateModePresetBody,
  ListModePresetsResponse,
  ModePresetPublic,
  UpdateModePresetBody,
} from '@harnesys/contracts';
import { CreateModePresetBodySchema, UpdateModePresetBodySchema } from '@harnesys/contracts';
import { CreateModePresetUseCase } from '../../application/mode-presets/create-mode-preset.use-case.ts';
import { DeleteModePresetUseCase } from '../../application/mode-presets/delete-mode-preset.use-case.ts';
import { ListModePresetsUseCase } from '../../application/mode-presets/list-mode-presets.use-case.ts';
import { UpdateModePresetUseCase } from '../../application/mode-presets/update-mode-preset.use-case.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { AgentManageGuard } from '../guards/org-capability.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/mode-presets')
export class ModePresetsController {
  constructor(
    private readonly listPresets: ListModePresetsUseCase,
    private readonly createPreset: CreateModePresetUseCase,
    private readonly updatePreset: UpdateModePresetUseCase,
    private readonly deletePreset: DeleteModePresetUseCase,
  ) {}

  @Get()
  list(@Param('orgId') orgId: string): Promise<ListModePresetsResponse> {
    return this.listPresets.execute({ orgId });
  }

  @UseGuards(AgentManageGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @Body(CreateModePresetBodySchema) body: CreateModePresetBody,
  ): Promise<ModePresetPublic> {
    return this.createPreset.execute({ orgId, body });
  }

  @UseGuards(AgentManageGuard)
  @Patch(':id')
  update(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @Body(UpdateModePresetBodySchema) body: UpdateModePresetBody,
  ): Promise<ModePresetPublic> {
    return this.updatePreset.execute({ orgId, id, body });
  }

  @UseGuards(AgentManageGuard)
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('orgId') orgId: string, @Param('id') id: string): Promise<void> {
    return this.deletePreset.execute({ orgId, id });
  }
}
