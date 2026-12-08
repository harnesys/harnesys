export interface ActorsTable {
  org_id: string;
  id: string;
  kind: string;
  ref_id: string;
  display_name: string;
  handle: string | null;
  avatar: string | null;
  color: string | null;
  status: string;
  listed: number;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}
