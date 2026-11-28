import { Controller, Get, Param } from '@harnesys/brix';
import { ExportThreadUseCase } from '../../application/threads/export-thread.use-case.ts';

@Controller('orgs/:orgId/threads/:threadId/export')
export class ThreadExportController {
  constructor(private readonly exportThread: ExportThreadUseCase) {}

  @Get()
  async download(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
  ): Promise<Response> {
    const { fileName, filePath } = await this.exportThread.execute({ orgId, threadId });
    const file = Bun.file(filePath);
    return new Response(file, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    });
  }
}
