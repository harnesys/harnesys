import { Injectable } from '@harnesys/brix';
import type { CreateStaticPreviewBody, PreviewSessionView } from '@harnesys/contracts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { PreviewSourceNotLocalException } from '../../domain/preview/preview.error.ts';
import { normalizePreviewRelativePath } from '../../domain/preview/preview-path.ts';
import { PreviewRootResolverPort } from '../../domain/preview/preview-root-resolver.port.ts';
import { createPreviewSession } from '../../domain/preview/preview-session.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import type { PreviewRequestOrigin } from '../../domain/preview/preview-url.port.ts';
import { PreviewUrlPort } from '../../domain/preview/preview-url.port.ts';
import { SourceNotFoundException } from '../../domain/source/source.error.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { toPreviewSessionView } from './preview-session.view.ts';

export interface CreateStaticPreviewRequest {
  orgId: string;
  body: CreateStaticPreviewBody;
  request: PreviewRequestOrigin;
}

@Injectable()
export class CreateStaticPreviewUseCase {
  constructor(
    private readonly registry: PreviewSessionRegistryPort,
    private readonly urlPort: PreviewUrlPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly sources: SourceRegistryPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly rootResolver: PreviewRootResolverPort,
  ) {}

  async execute(request: CreateStaticPreviewRequest): Promise<PreviewSessionView> {
    const hostId = this.machineConfig.get().id;
    const source = await this.sources.findById(request.orgId, request.body.sourceId);
    if (!source) {
      throw new SourceNotFoundException(request.body.sourceId);
    }
    if (source.distribution.kind !== 'host-bound' || source.distribution.hostId !== hostId) {
      throw new PreviewSourceNotLocalException(
        request.body.sourceId,
        hostId,
        source.distribution.kind,
      );
    }
    const normalizedPath = normalizePreviewRelativePath(request.body.path);
    const requestedWorktreeId = request.body.worktreeId?.trim() || null;
    const resolved = await this.sourceLocation.resolve({
      orgId: request.orgId,
      sourceId: request.body.sourceId,
      hostId,
      ...(requestedWorktreeId ? { worktreeId: requestedWorktreeId } : {}),
    });
    const rootPath = await this.rootResolver.resolveStaticRoot({
      projectRoot: resolved.absoluteRoot,
      relativePath: normalizedPath,
    });
    const existing = this.registry.findActiveByDedupe({
      kind: 'static',
      orgId: request.orgId,
      sourceId: request.body.sourceId,
      worktreeId: resolved.worktreeId,
      path: normalizedPath,
    });
    if (existing) {
      return toPreviewSessionView(existing, this.urlPort, request.request);
    }
    const session = createPreviewSession({
      orgId: request.orgId,
      kind: 'static',
      name: normalizedPath === '' ? 'Project root' : normalizedPath,
      sourceId: request.body.sourceId,
      path: normalizedPath,
      worktreeId: resolved.worktreeId,
      port: null,
      rootPath,
      externalOrigin: null,
    });
    this.registry.save(session);
    return toPreviewSessionView(session, this.urlPort, request.request);
  }
}
