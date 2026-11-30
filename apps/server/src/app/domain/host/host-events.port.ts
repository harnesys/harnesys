export interface HostJobChangedEvent {
  orgId: string;
  hostId: string;
  jobId: string;
  seq: number;
}

export type HostsChangedListener = (orgId: string) => void;

export type HostJobChangedListener = (event: HostJobChangedEvent) => void;

export abstract class HostEventsPort {
  abstract subscribeHosts(listener: HostsChangedListener): () => void;
  abstract emitHostsChanged(orgId: string): void;
  abstract subscribeJob(listener: HostJobChangedListener): () => void;
  abstract emitJobChanged(orgId: string, hostId: string, jobId: string, seq: number): void;
}
