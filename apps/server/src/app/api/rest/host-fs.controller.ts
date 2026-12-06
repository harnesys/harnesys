import { Body, Controller, Post } from '@harnesys/brix';
import { z } from 'zod';
import { BrowseHostDirsUseCase } from '../../application/source/browse-host-dirs.use-case.ts';
import {
  type CreateHostDirResult,
  CreateHostDirUseCase,
} from '../../application/source/create-host-dir.use-case.ts';
import type { HostDirectoryListing } from '../../domain/content/host-directory.ts';

// Folders of this machine belong to no organization, so only a session is
// required (the global SessionGuard): the same signed-in user can create an
// organization, become its owner and pick or create the very same folders.
const BrowseHostDirsBodySchema = z.object({ path: z.string().optional() });
type BrowseHostDirsBody = z.infer<typeof BrowseHostDirsBodySchema>;

const CreateHostDirBodySchema = z.object({ path: z.string().min(1) });
type CreateHostDirBody = z.infer<typeof CreateHostDirBodySchema>;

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
