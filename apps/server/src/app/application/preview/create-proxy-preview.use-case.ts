import { Configuration, Injectable } from '@harnesys/brix';
import type { CreateProxyPreviewBody, PreviewSessionView } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import { PreviewPortReservedException } from '../../domain/preview/preview.error.ts';
import { createPreviewSession } from '../../domain/preview/preview-session.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import type { PreviewRequestOrigin } from '../../domain/preview/preview-url.port.ts';
import { PreviewUrlPort } from '../../domain/preview/preview-url.port.ts';
import { toPreviewSessionView } from './preview-session.view.ts';

export interface CreateProxyPreviewRequest {
  orgId: string;
  body: CreateProxyPreviewBody;
  request: PreviewRequestOrigin;
}

@Injectable()
export class CreateProxyPreviewUseCase {
  constructor(
    private readonly registry: PreviewSessionRegistryPort,
    private readonly urlPort: PreviewUrlPort,
    @Configuration() private readonly config: AppConfig & { server?: { port?: number } },
  ) {}

  execute(request: CreateProxyPreviewRequest): PreviewSessionView {
    const port = request.body.port;
    if (port === this.config.server?.port) {
      throw new PreviewPortReservedException(port);
    }
    const existing = this.registry.findActiveByDedupe({
      kind: 'proxy',
      orgId: request.orgId,
      port,
    });
    if (existing) {
      return toPreviewSessionView(existing, this.urlPort, request.request);
    }
    const session = createPreviewSession({
      orgId: request.orgId,
      kind: 'proxy',
      name: `localhost:${port}`,
      sourceId: null,
      path: null,
      worktreeId: null,
      port,
      rootPath: null,
    });
    this.registry.save(session);
    return toPreviewSessionView(session, this.urlPort, request.request);
  }
}
