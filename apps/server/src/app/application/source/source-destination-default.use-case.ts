import { Injectable } from '@harnesys/brix';
import { SourceDestinationPort } from '../../domain/source/source-destination.port.ts';
import { safeFolderName } from '../../domain/source/source-path.ts';

export interface GetSourceDestinationDefaultInput {
  orgId: string;
  hostId: string;
  name: string;
}

export interface GetSourceDestinationDefaultResult {
  path: string;
}

@Injectable()
export class GetSourceDestinationDefaultUseCase {
  constructor(private readonly destinations: SourceDestinationPort) {}

  async execute(
    input: GetSourceDestinationDefaultInput,
  ): Promise<GetSourceDestinationDefaultResult> {
    const path = await this.destinations.defaultPath({
      orgId: input.orgId,
      hostId: input.hostId,
      folderName: safeFolderName(input.name),
    });
    return { path };
  }
}
