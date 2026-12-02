import type {
  HostConnectionStatus,
  HostFacts,
  HostFleetConfig,
  HostKeyEntry,
  HostTransport,
} from '@harnesys/contracts';

export interface HostConnectionRecord {
  id: string;
  orgId: string;
  name: string;
  description: string;
  transport: HostTransport;
  hostKeys: HostKeyEntry[];
  nodeId: string | null;
  fleet: HostFleetConfig | null;
  facts: HostFacts | null;
  status: HostConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface InsertHostConnectionInput {
  id: string;
  name: string;
  description: string;
  transport: HostTransport;
  hostKeys: HostKeyEntry[];
  nodeId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateHostConnectionPatch {
  name?: string;
  description?: string;
  transport?: HostTransport;
  updatedAt: string;
}

export abstract class HostConnectionRepositoryPort {
  abstract list(orgId: string): Promise<HostConnectionRecord[]>;
  abstract findById(orgId: string, connectionId: string): Promise<HostConnectionRecord | null>;
  abstract findByName(orgId: string, name: string): Promise<HostConnectionRecord | null>;
  abstract insert(orgId: string, input: InsertHostConnectionInput): Promise<HostConnectionRecord>;
  abstract update(
    orgId: string,
    connectionId: string,
    patch: UpdateHostConnectionPatch,
  ): Promise<HostConnectionRecord>;
  abstract remove(orgId: string, connectionId: string): Promise<void>;
  abstract setNodeId(orgId: string, connectionId: string, nodeId: string | null): Promise<void>;
  abstract setStatus(
    orgId: string,
    connectionId: string,
    status: HostConnectionStatus,
  ): Promise<void>;
  abstract setFacts(orgId: string, connectionId: string, facts: HostFacts | null): Promise<void>;
  abstract setFleet(
    orgId: string,
    connectionId: string,
    fleet: HostFleetConfig | null,
  ): Promise<void>;
  abstract setHostKeys(
    orgId: string,
    connectionId: string,
    hostKeys: HostKeyEntry[],
  ): Promise<void>;
}
