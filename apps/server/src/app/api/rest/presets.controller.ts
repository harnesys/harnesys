import {
  Body,
  BodyLimit,
  Controller,
  Ctx,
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
  ImportPresetsResponse,
  ListPresetDetailsResponse,
  ListPresetsQuery,
  ListPresetsResponse,
  PresetDetail,
  SavePresetBody,
} from '@harnesys/contracts';
import {
  AGENT_PRESET_MAX_ARCHIVE_BYTES,
  AGENT_PRESET_MAX_BYTES,
  ListPresetsQuerySchema,
  SavePresetBodySchema,
} from '@harnesys/contracts';
import type { Context } from 'hono';
import { DeletePresetUseCase } from '../../application/presets/delete-preset.use-case.ts';
import { ExportPresetUseCase } from '../../application/presets/export-preset.use-case.ts';
import { GetPresetUseCase } from '../../application/presets/get-preset.use-case.ts';
import { ImportPresetsUseCase } from '../../application/presets/import-presets.use-case.ts';
import { ListPresetsUseCase } from '../../application/presets/list-presets.use-case.ts';
import { SavePresetUseCase } from '../../application/presets/save-preset.use-case.ts';
import { PresetValidationException } from '../../domain/presets/preset.error.ts';
import { HostAdminGuard } from '../guards/host-admin.guard.ts';

const PRESET_BODY_LIMIT_BYTES = AGENT_PRESET_MAX_BYTES + 1024 * 1024;
const PRESET_IMPORT_BODY_LIMIT_BYTES = AGENT_PRESET_MAX_ARCHIVE_BYTES + 1024 * 1024;

@Controller('presets')
export class PresetsController {
  constructor(
    private readonly listPresets: ListPresetsUseCase,
    private readonly getPreset: GetPresetUseCase,
    private readonly savePreset: SavePresetUseCase,
    private readonly deletePreset: DeletePresetUseCase,
    private readonly exportPreset: ExportPresetUseCase,
    private readonly importPresets: ImportPresetsUseCase,
  ) {}

  @Get()
  async list(
    @Query(ListPresetsQuerySchema) query: ListPresetsQuery,
  ): Promise<ListPresetsResponse | ListPresetDetailsResponse> {
    return this.listPresets.execute(query);
  }

  @Get(':kind/:owner/:name')
  async get(
    @Param('kind') kind: string,
    @Param('owner') owner: string,
    @Param('name') name: string,
  ): Promise<PresetDetail> {
    return this.getPreset.execute({ kind, id: `${owner}/${name}` });
  }

  @UseGuards(HostAdminGuard)
  @BodyLimit(PRESET_BODY_LIMIT_BYTES)
  @Post()
  @HttpCode(201)
  async save(@Body(SavePresetBodySchema) body: SavePresetBody): Promise<PresetDetail> {
    return this.savePreset.execute({ body });
  }

  @UseGuards(HostAdminGuard)
  @BodyLimit(PRESET_BODY_LIMIT_BYTES)
  @Patch(':kind/:owner/:name')
  async replace(
    @Param('kind') kind: string,
    @Param('owner') owner: string,
    @Param('name') name: string,
    @Body(SavePresetBodySchema) body: SavePresetBody,
  ): Promise<PresetDetail> {
    return this.savePreset.execute({ body, path: { kind, id: `${owner}/${name}` } });
  }

  @UseGuards(HostAdminGuard)
  @Delete(':kind/:owner/:name')
  @HttpCode(204)
  async remove(
    @Param('kind') kind: string,
    @Param('owner') owner: string,
    @Param('name') name: string,
  ): Promise<void> {
    await this.deletePreset.execute({ kind, id: `${owner}/${name}` });
  }

  @Get(':kind/:owner/:name/export')
  async download(
    @Param('kind') kind: string,
    @Param('owner') owner: string,
    @Param('name') name: string,
  ): Promise<Response> {
    const exported = await this.exportPreset.execute({ kind, id: `${owner}/${name}` });
    return new Response(exported.bytes, {
      headers: {
        'content-type': exported.contentType,
        'content-disposition': `attachment; filename="${exported.fileName}"`,
      },
    });
  }

  @UseGuards(HostAdminGuard)
  @BodyLimit(PRESET_IMPORT_BODY_LIMIT_BYTES)
  @Post('import')
  async importFile(@Ctx() ctx: Context): Promise<ImportPresetsResponse> {
    const contentType = ctx.req.header('content-type') ?? '';
    let bytes: Uint8Array;
    let fileName: string | undefined;
    if (contentType.toLowerCase().includes('multipart/form-data')) {
      const body = await ctx.req.parseBody();
      const file = body.file;
      if (!(file instanceof File)) {
        throw new PresetValidationException(
          'multipart form must include a "file" field with an agent preset archive',
        );
      }
      bytes = new Uint8Array(await file.arrayBuffer());
      fileName = file.name || undefined;
    } else {
      bytes = new Uint8Array(await ctx.req.arrayBuffer());
    }
    if (bytes.byteLength === 0) {
      throw new PresetValidationException('preset import file is empty');
    }
    return this.importPresets.execute({ bytes, ...(fileName !== undefined ? { fileName } : {}) });
  }
}
