import { Injectable } from '@harnesys/brix';
import {
  HostEventsPort,
  type HostJobChangedEvent,
  type HostJobChangedListener,
  type HostsChangedListener,
} from '../../domain/host/host-events.port.ts';

@Injectable()
export class HostEventsAdapter extends HostEventsPort {
  private readonly hostListeners = new Set<HostsChangedListener>();
  private readonly jobListeners = new Set<HostJobChangedListener>();

  subscribeHosts(listener: HostsChangedListener): () => void {
    this.hostListeners.add(listener);
    return () => {
      this.hostListeners.delete(listener);
    };
  }

  emitHostsChanged(orgId: string): void {
    for (const listener of [...this.hostListeners]) {
      try {
        listener(orgId);
      } catch {}
    }
  }

  subscribeJob(listener: HostJobChangedListener): () => void {
    this.jobListeners.add(listener);
    return () => {
      this.jobListeners.delete(listener);
    };
  }

  emitJobChanged(orgId: string, hostId: string, jobId: string, seq: number): void {
    const event: HostJobChangedEvent = { orgId, hostId, jobId, seq };
    for (const listener of [...this.jobListeners]) {
      try {
        listener(event);
      } catch {}
    }
  }
}
