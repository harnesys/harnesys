import type { NodeStatus } from '@harnesys/contracts';

export interface NodeRecord {
  id: string;
  name: string;
  role: 'relay' | 'worker';
  tokenHash: string | null;
  lastSeenAt: string | null;
  status: NodeStatus;
  enrolledAt: string;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  dockerAvailable: boolean | null;
  osSandboxAvailable: boolean | null;
}

export interface InsertNodeInput {
  id: string;
  name: string;
  role: 'relay' | 'worker';
  tokenHash: string | null;
  enrolledAt: string;
  status?: NodeStatus;
  lastSeenAt?: string | null;
}

export abstract class NodeRepository {
  abstract insert(orgId: string, node: InsertNodeInput): Promise<void>;
  abstract findById(orgId: string, nodeId: string): Promise<NodeRecord | null>;
  abstract findByName(orgId: string, name: string): Promise<NodeRecord | null>;
  abstract findByTokenHash(orgId: string, tokenHash: string): Promise<NodeRecord | null>;
  abstract list(orgId: string): Promise<NodeRecord[]>;
  abstract updatePresence(
    orgId: string,
    nodeId: string,
    patch: {
      lastSeenAt: string;
      status: NodeStatus;
      diskFreeBytes?: number | null;
      diskTotalBytes?: number | null;
      dockerAvailable?: boolean | null;
      osSandboxAvailable?: boolean | null;
    },
  ): Promise<void>;
  abstract setStatus(orgId: string, nodeId: string, status: NodeStatus): Promise<void>;
  abstract updateRoleAndToken(
    orgId: string,
    nodeId: string,
    patch: { role: 'relay' | 'worker'; tokenHash: string | null },
  ): Promise<void>;
  abstract remove(orgId: string, nodeId: string): Promise<void>;
  abstract readOrgName(orgId: string): Promise<string | null>;
  abstract exportDbBytes(orgId: string): Promise<Uint8Array>;
  abstract importDbBytes(orgId: string, bytes: Uint8Array): Promise<void>;
}
