export interface ThreadMessageRatingsTable {
  org_id: string;
  thread_id: string;
  thread_seq: number;
  actor_id: string;
  value: number;
  created_at: string;
  updated_at: string;
}

export interface ThreadMessageRatingsTables {
  thread_message_ratings: ThreadMessageRatingsTable;
}

declare module './org-db.ts' {
  interface OrgDB extends ThreadMessageRatingsTables {}
}
