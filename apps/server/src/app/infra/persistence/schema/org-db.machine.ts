import type { Generated } from 'kysely';

export interface OrgTicketKeysTable {
  org_id: string;
  key: string;
  created_at: string;
  rotated_at: string | null;
}

export interface OrgsTable {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface NodesTable {
  org_id: string;
  id: string;
  name: string;
  role: string;
  token_hash: string | null;
  last_seen_at: string | null;
  status: Generated<string>;
  enrolled_at: string;
  disk_free_bytes: number | null;
  disk_total_bytes: number | null;
  docker_available: boolean | null;
  os_sandbox_available?: boolean | null;
}
