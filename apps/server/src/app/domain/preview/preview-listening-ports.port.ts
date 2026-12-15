import type { PreviewListeningPort } from '@harnesys/contracts';

export abstract class PreviewListeningPortsPort {
  abstract list(): Promise<PreviewListeningPort[]>;
}
