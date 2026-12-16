import { EntityNotFoundException, Injectable, ValidationException } from '@harnesys/brix';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import {
  fileHasServer,
  readOrgLspFile,
  withoutServer,
  writeOrgLspFile,
} from '../../domain/lsp/org-lsp-file.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';

export interface DeleteOrgLspServerRequest {
  orgId: string;
  serverId: string;
}

@Injectable()
export class DeleteOrgLspServerUseCase {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly lsp: LspPort,
  ) {}

  async execute(request: DeleteOrgLspServerRequest): Promise<void> {
    if (request.serverId.startsWith('plugin:')) {
      throw new ValidationException(`lsp server ${request.serverId} belongs to a plugin`);
    }
    this.layout.ensureOrgDir(request.orgId);
    const path = this.layout.lspConfigPath(request.orgId);
    const file = readOrgLspFile(path);
    if (!fileHasServer(file, request.serverId)) {
      throw new EntityNotFoundException('lsp server not found', { serverId: request.serverId });
    }
    writeOrgLspFile(path, withoutServer(file.raw, request.serverId));
    this.lsp.invalidateServer(request.orgId, request.serverId);
  }
}
