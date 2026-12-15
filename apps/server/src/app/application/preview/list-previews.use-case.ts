import { Injectable } from '@harnesys/brix';
import type { ListPreviewsResponse } from '@harnesys/contracts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import type { PreviewRequestOrigin } from '../../domain/preview/preview-url.port.ts';
import { PreviewUrlPort } from '../../domain/preview/preview-url.port.ts';
import { toPreviewSessionView } from './preview-session.view.ts';

export interface ListPreviewsRequest {
  orgId: string;
  request: PreviewRequestOrigin;
}

@Injectable()
export class ListPreviewsUseCase {
  constructor(
    private readonly registry: PreviewSessionRegistryPort,
    private readonly urlPort: PreviewUrlPort,
  ) {}

  execute(request: ListPreviewsRequest): ListPreviewsResponse {
    return {
      sessions: this.registry
        .listByOrg(request.orgId)
        .map((session) => toPreviewSessionView(session, this.urlPort, request.request)),
    };
  }
}
