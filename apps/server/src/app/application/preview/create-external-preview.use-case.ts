import { Injectable } from '@harnesys/brix';
import type { CreateExternalPreviewBody, PreviewSessionView } from '@harnesys/contracts';
import { ExternalPreviewTargetResolverPort } from '../../domain/preview/external-preview-target.port.ts';
import { createPreviewSession } from '../../domain/preview/preview-session.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import type { PreviewRequestOrigin } from '../../domain/preview/preview-url.port.ts';
import { PreviewUrlPort } from '../../domain/preview/preview-url.port.ts';
import { toPreviewSessionView } from './preview-session.view.ts';

export interface CreateExternalPreviewRequest {
  orgId: string;
  body: CreateExternalPreviewBody;
  request: PreviewRequestOrigin;
}

@Injectable()
export class CreateExternalPreviewUseCase {
  constructor(
    private readonly registry: PreviewSessionRegistryPort,
    private readonly urlPort: PreviewUrlPort,
    private readonly targets: ExternalPreviewTargetResolverPort,
  ) {}

  async execute(request: CreateExternalPreviewRequest): Promise<PreviewSessionView> {
    const target = await this.targets.resolveInitialTarget(request.body.url);
    const externalUrl = `${target.origin}${target.path}`;
    const existing = this.registry.findActiveByDedupe({
      kind: 'external',
      orgId: request.orgId,
      externalUrl,
    });
    if (existing) {
      return toPreviewSessionView(existing, this.urlPort, request.request);
    }
    const session = createPreviewSession({
      orgId: request.orgId,
      kind: 'external',
      name: target.host,
      sourceId: null,
      path: target.path,
      worktreeId: null,
      port: null,
      rootPath: null,
      externalOrigin: target.origin,
    });
    this.registry.save(session);
    return toPreviewSessionView(session, this.urlPort, request.request);
  }
}
