import { Injectable } from '@harnesys/brix';
import type { TransportAskReply } from '../../../../domain/addons/transport-session.ts';

export type TransportAskOutcome = 'answered' | 'refused' | 'unhandled';

export type TransportAskHandler = (reply: TransportAskReply) => Promise<TransportAskOutcome>;

@Injectable()
export class TransportAskRegistry {
  private handler: TransportAskHandler | null = null;

  register(handler: TransportAskHandler): () => void {
    this.handler = handler;
    return () => {
      if (this.handler === handler) {
        this.handler = null;
      }
    };
  }

  async tryAnswer(reply: TransportAskReply): Promise<TransportAskOutcome> {
    return (await this.handler?.(reply)) ?? 'unhandled';
  }
}
