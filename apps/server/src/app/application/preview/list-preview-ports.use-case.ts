import { Injectable } from '@harnesys/brix';
import type { ListPreviewPortsResponse } from '@harnesys/contracts';
import { PreviewListeningPortsPort } from '../../domain/preview/preview-listening-ports.port.ts';

@Injectable()
export class ListPreviewPortsUseCase {
  constructor(private readonly ports: PreviewListeningPortsPort) {}

  async execute(): Promise<ListPreviewPortsResponse> {
    return { ports: await this.ports.list() };
  }
}
