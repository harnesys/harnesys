import { Body, Controller, Post, UseGuards } from '@harnesys/brix';
import { z } from 'zod';
import { BrowseHostDirsUseCase } from '../../application/source/browse-host-dirs.use-case.ts';
import {
  type CreateHostDirResult,
  CreateHostDirUseCase,
} from '../../application/source/create-host-dir.use-case.ts';
import type { HostDirectoryListing } from '../../domain/content/host-directory.ts';
import { HostAdminGuard } from '../guards/host-admin.guard.ts';

// Browsing and creating host directories is restricted to host admins.
const BrowseHostDirsBodySchema = z.object({ path: z.string().optional() });
type BrowseHostDirsBody = z.infer<typeof BrowseHostDirsBodySchema>;

const CreateHostDirBodySchema = z.object({ path: z.string().min(1) });
type CreateHostDirBody = z.infer<typeof CreateHostDirBodySchema>;

@UseGuards(HostAdminGuard)
@Controller('host')
export class HostFsController {
  constructor(
    private readonly browseHostDirs: BrowseHostDirsUseCase,
    private readonly createHostDir: CreateHostDirUseCase,
  ) {}

  @Post('browse-dirs')
  async browse(
    @Body(BrowseHostDirsBodySchema) body: BrowseHostDirsBody,
  ): Promise<HostDirectoryListing> {
    return await this.browseHostDirs.execute({ path: body.path });
  }

  @Post('create-dir')
  async createDir(
    @Body(CreateHostDirBodySchema) body: CreateHostDirBody,
  ): Promise<CreateHostDirResult> {
    return await this.createHostDir.execute({ path: body.path });
  }
}
