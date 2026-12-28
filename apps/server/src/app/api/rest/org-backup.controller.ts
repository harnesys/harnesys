import {
  Body,
  BodyLimit,
  Controller,
  Ctx,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
  ValidationException,
} from '@harnesys/brix';
import type { MachineOrgEntry, SourceBackupListResponse } from '@harnesys/contracts';
import type { Context } from 'hono';
import { z } from 'zod';
import { ListBackupSourcesUseCase } from '../../application/backup/list-backup-sources.use-case.ts';
import { UpdateBackupSourcesUseCase } from '../../application/backup/update-backup-sources.use-case.ts';
import { ExportOrgBackupUseCase } from '../../application/org-machine/export-org-backup.use-case.ts';
import { ExportOrgDbUseCase } from '../../application/org-machine/export-org-db.use-case.ts';
import { ImportOrgBackupUseCase } from '../../application/org-machine/import-org-backup.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { HostAdminGuard } from '../guards/host-admin.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

const BackupSourceUpdatesSchema = z.object({
  sources: z
    .array(
      z.object({
        sourceId: z.string().uuid(),
        include: z.boolean(),
      }),
    )
    .min(1),
});

type BackupSourceUpdatesBody = z.infer<typeof BackupSourceUpdatesSchema>;

const ExternalRemapSchema = z.array(z.object({ from: z.string().min(1), to: z.string().min(1) }));

const ORG_BACKUP_UPLOAD_BODY_LIMIT_BYTES = 64 * 1024 * 1024;

@Controller('orgs')
export class OrgBackupController {
  constructor(
    private readonly exportBackup: ExportOrgBackupUseCase,
    private readonly exportDb: ExportOrgDbUseCase,
    private readonly importBackup: ImportOrgBackupUseCase,
    private readonly listBackupSources: ListBackupSourcesUseCase,
    private readonly updateBackupSources: UpdateBackupSourcesUseCase,
  ) {}

  @UseGuards(OrgAccessGuard, OrgUpdateGuard)
  @Get(':orgId/backup')
  async download(@Param('orgId') orgId: string): Promise<Response> {
    const { archivePath, fileName } = await this.exportBackup.execute({ orgId });
    const file = Bun.file(archivePath);
    return new Response(file, {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    });
  }

  @UseGuards(OrgAccessGuard, OrgUpdateGuard)
  @Get(':orgId/backup/sources')
  async backupSources(@Param('orgId') orgId: string): Promise<SourceBackupListResponse> {
    return this.listBackupSources.execute({ orgId });
  }

  @UseGuards(OrgAccessGuard, OrgUpdateGuard)
  @Patch(':orgId/backup/sources')
  async updateBackupSourceSelection(
    @Param('orgId') orgId: string,
    @Body(BackupSourceUpdatesSchema) body: BackupSourceUpdatesBody,
  ): Promise<SourceBackupListResponse> {
    return this.updateBackupSources.execute({ orgId, updates: body.sources });
  }

  @UseGuards(OrgAccessGuard, OrgUpdateGuard)
  @Get(':orgId/database')
  async database(@Param('orgId') orgId: string): Promise<Response> {
    const { filePath, fileName } = await this.exportDb.execute({ orgId });
    const file = Bun.file(filePath);
    return new Response(file, {
      headers: {
        'Content-Type': 'application/x-sqlite3',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    });
  }

  @UseGuards(HostAdminGuard)
  @BodyLimit(ORG_BACKUP_UPLOAD_BODY_LIMIT_BYTES)
  @Post('restore')
  @HttpCode(201)
  async restore(
    @Ctx() ctx: Context,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<MachineOrgEntry> {
    const body = await ctx.req.parseBody();
    const file = body.file;
    const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : undefined;
    return this.importBackup.execute({
      ...(bytes === undefined ? {} : { bytes }),
      ...(typeof body.archiveId === 'string' && body.archiveId.length > 0
        ? { archiveId: body.archiveId }
        : {}),
      userId: principal.userId,
      externalRemap: parseExternalRemap(body.externalRemap),
    });
  }
}

function parseExternalRemap(value: unknown): Array<{ from: string; to: string }> | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new ValidationException('externalRemap must be valid JSON');
    }
  }
  const result = ExternalRemapSchema.safeParse(parsed);
  if (!result.success) {
    throw new ValidationException('externalRemap must be an array of { from, to } paths');
  }
  return result.data;
}
