import {
  Controller,
  Ctx,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
  ValidationException,
} from '@harnesys/brix';
import type { MachineOrgEntry } from '@harnesys/contracts';
import type { Context } from 'hono';
import { ExportOrgBackupUseCase } from '../../application/org-machine/export-org-backup.use-case.ts';
import { ExportOrgDbUseCase } from '../../application/org-machine/export-org-db.use-case.ts';
import { ImportOrgBackupUseCase } from '../../application/org-machine/import-org-backup.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { OrgUpdateGuard } from '../guards/org-update.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs')
export class OrgBackupController {
  constructor(
    private readonly exportBackup: ExportOrgBackupUseCase,
    private readonly exportDb: ExportOrgDbUseCase,
    private readonly importBackup: ImportOrgBackupUseCase,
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

  @Post('restore')
  @HttpCode(201)
  async restore(
    @Ctx() ctx: Context,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<MachineOrgEntry> {
    const body = await ctx.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      throw new ValidationException('Backup archive file is required');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return this.importBackup.execute({ bytes, userId: principal.userId });
  }
}
