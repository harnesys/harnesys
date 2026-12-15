import { Injectable } from '@harnesys/brix';
import type { DeletePreviewResponse } from '@harnesys/contracts';
import { PreviewSessionNotFoundException } from '../../domain/preview/preview.error.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';

export interface DeletePreviewRequest {
  orgId: string;
  id: string;
}

@Injectable()
export class DeletePreviewUseCase {
  constructor(private readonly registry: PreviewSessionRegistryPort) {}

  execute(request: DeletePreviewRequest): DeletePreviewResponse {
    if (!this.registry.delete(request.orgId, request.id)) {
      throw new PreviewSessionNotFoundException(request.id);
    }
    return { ok: true };
  }
}
