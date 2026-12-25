export type FeedsPackSeverity = 'info' | 'success' | 'warning' | 'error';

export interface FeedsPackFeed {
  id: string;
  name: string;
  description: string;
  visibility: 'personal' | 'org';
}

export interface FeedsPackListInput {
  orgId: string;
  agentId: string;
}

export interface FeedsPackListResult {
  items: FeedsPackFeed[];
}

export interface FeedsPackInlineAttachmentInput {
  name: string;
  mediaType?: string;
  dataBase64: string;
}

export interface FeedsPackArtifactAttachmentInput {
  artifactId: string;
  name?: string;
  mediaType?: string;
}

export type FeedsPackAttachmentInput =
  | FeedsPackInlineAttachmentInput
  | FeedsPackArtifactAttachmentInput;

export interface FeedsPackPostInput {
  orgId: string;
  agentId: string;
  agentName?: string;
  threadId: string;
  title: string;
  body?: string;
  blocks?: unknown[];
  severity?: FeedsPackSeverity;
  tags?: string[];
  feedIds?: string[];
  attachments?: FeedsPackAttachmentInput[];
}

export interface FeedsPackPostResult {
  entryId: string;
  created: boolean;
  deliveredFeedIds: string[];
  deliveredFeedCount: number;
  attachmentCount: number;
}

/**
 * Port the `feeds` pack tools call. Implemented server-side over feed
 * use-cases; the port interface lives here so the pack stays decoupled from
 * server internals.
 */
export interface FeedsPackPort {
  listFeeds(input: FeedsPackListInput): Promise<FeedsPackListResult>;
  post(input: FeedsPackPostInput): Promise<FeedsPackPostResult>;
}
