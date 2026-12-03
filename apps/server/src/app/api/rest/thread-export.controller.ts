import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import { ExportThreadUseCase } from '../../application/threads/export-thread.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads/:threadId/export')
export class ThreadExportController {
  constructor(private readonly exportThread: ExportThreadUseCase) {}

  @Get()
  async download(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<Response> {
    const { fileName, filePath } = await this.exportThread.execute({ orgId, threadId, principal });
    const file = Bun.file(filePath);
    return new Response(file, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    });
  }
}
