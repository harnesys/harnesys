import { ValidationException } from '@harnesys/brix';
import type { FeedBlock, FeedSeverity } from '@harnesys/contracts';
import {
  FEED_BLOCKS_MAX,
  FEED_BODY_MAX,
  FEED_TAGS_MAX,
  FEED_TITLE_MAX,
  FeedBlockSchema,
  FeedSeveritySchema,
} from '@harnesys/contracts';
import type {
  FeedsPackFeed,
  FeedsPackListInput,
  FeedsPackListResult,
  FeedsPackPort,
  FeedsPackPostInput,
  FeedsPackPostResult,
} from 'harnesys';
import { z } from 'zod';
import type { OrgFeedsToolDeps } from '../../../application/feeds/feed-tools.holder.ts';
import {
  FeedAttachmentsInputSchema,
  type ParsedFeedAttachment,
  prepareFeedAttachments,
  toParsedAttachments,
} from './org-feeds.attachments.ts';

const FEED_TAG_MAX = 80;

const PostInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'title is required')
    .max(FEED_TITLE_MAX, `title must be at most ${FEED_TITLE_MAX} characters`),
  body: z
    .string()
    .max(FEED_BODY_MAX, `body must be at most ${FEED_BODY_MAX} characters`)
    .optional(),
  blocks: z.array(FeedBlockSchema).max(FEED_BLOCKS_MAX).default([]),
  severity: FeedSeveritySchema.optional(),
  tags: z.array(z.string().trim().min(1).max(FEED_TAG_MAX)).max(FEED_TAGS_MAX).default([]),
  attachments: FeedAttachmentsInputSchema,
});

interface ParsedPostInput {
  title: string;
  body?: string;
  blocks: FeedBlock[];
  severity?: FeedSeverity;
  tags: string[];
  attachments: ParsedFeedAttachment[];
}

export class OrgFeedsPackPort implements FeedsPackPort {
  constructor(private readonly deps: OrgFeedsToolDeps) {}

  async listFeeds(input: FeedsPackListInput): Promise<FeedsPackListResult> {
    const { actor } = await this.resolveAgent(input);
    return { items: await this.sharedFeeds(input.orgId, actor.id) };
  }

  async post(input: FeedsPackPostInput): Promise<FeedsPackPostResult> {
    const { agentId, actor } = await this.resolveAgent(input);
    const parsed = parsePostInput(input);
    const feedIds = await this.resolveTargetFeedIds(input.orgId, actor.id, input.feedIds);
    const preparedAttachments = await prepareFeedAttachments(
      this.deps.workflowArtifacts,
      input.orgId,
      parsed.attachments,
    );
    const agentLabel = input.agentName?.trim() || actor.displayName.trim() || agentId;
    const rawThreadId = typeof input.threadId === 'string' ? input.threadId.trim() : '';
    const refs = {
      threadId: rawThreadId.length > 0 && rawThreadId !== '_' ? rawThreadId : null,
    };
    const result = await this.deps.publishEntry.execute({
      orgId: input.orgId,
      actorId: actor.id,
      actorKind: 'agent',
      actorLabel: agentLabel,
      eventType: 'agent.post',
      title: parsed.title,
      ...(parsed.body !== undefined ? { body: parsed.body } : {}),
      blocks: parsed.blocks,
      ...(parsed.severity !== undefined ? { severity: parsed.severity } : {}),
      tags: parsed.tags,
      facets: { agentId },
      refs,
      ...(feedIds !== undefined ? { targetFeedIds: feedIds } : {}),
    });
    for (let index = 0; index < preparedAttachments.length; index += 1) {
      const attachment = preparedAttachments[index];
      if (attachment === undefined) {
        continue;
      }
      try {
        await this.deps.uploadAttachment.execute({
          orgId: input.orgId,
          entryId: result.entryId,
          name: attachment.name,
          mediaType: attachment.mediaType,
          bytes: attachment.bytes,
          actorId: actor.id,
          canWrite: true,
          canManageShared: false,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new ValidationException(
          `feed entry ${result.entryId} was posted, but uploading attachment ${index + 1}/${preparedAttachments.length} ("${attachment.name}") failed: ${reason}. The entry already exists; do not post it again.`,
        );
      }
    }
    return {
      entryId: result.entryId,
      created: result.created,
      deliveredFeedIds: result.deliveredFeedIds,
      deliveredFeedCount: result.deliveredFeedIds.length,
      attachmentCount: preparedAttachments.length,
    };
  }

  private async resolveAgent(input: {
    orgId: string;
    agentId: string;
  }): Promise<{ agentId: string; actor: { id: string; displayName: string } }> {
    const agentId = typeof input.agentId === 'string' ? input.agentId.trim() : '';
    if (agentId.length === 0 || agentId === '_') {
      throw new Error('feeds needs an agent run scope; start it from an agent run');
    }
    const actor = await this.deps.actors.ensureAgentActor(input.orgId, agentId);
    if (actor === null) {
      throw new Error(
        `feeds needs an active agent actor for agent ${agentId} in org ${input.orgId}`,
      );
    }
    return { agentId, actor };
  }

  private async sharedFeeds(orgId: string, actorId: string): Promise<FeedsPackFeed[]> {
    const feeds = await this.deps.listFeeds.execute({
      orgId,
      actorId,
      canManageShared: false,
      canWrite: true,
    });
    return feeds
      .filter((feed) => feed.visibility === 'org')
      .map((feed) => ({
        id: feed.id,
        name: feed.name,
        description: feed.description,
        visibility: feed.visibility,
      }));
  }

  private async resolveTargetFeedIds(
    orgId: string,
    actorId: string,
    raw: string[] | undefined,
  ): Promise<string[] | undefined> {
    if (raw === undefined) {
      return undefined;
    }
    if (!Array.isArray(raw)) {
      throw new ValidationException(
        'feedIds: must be an array of shared org feed ids from action "list"',
      );
    }
    if (raw.length === 0) {
      throw new ValidationException(
        'feedIds: must contain at least one shared org feed id; omit feedIds to publish to every feed matching agent.post rules',
      );
    }
    const feedIds: string[] = [];
    for (let index = 0; index < raw.length; index += 1) {
      const value = raw[index];
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if (trimmed.length === 0) {
        throw new ValidationException(
          `feedIds.${index}: must be a non-empty shared org feed id from action "list"`,
        );
      }
      if (!feedIds.includes(trimmed)) {
        feedIds.push(trimmed);
      }
    }
    const shared = await this.sharedFeeds(orgId, actorId);
    const known = new Set(shared.map((feed) => feed.id));
    const unknown = feedIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      const available =
        shared.length === 0
          ? 'no shared org feeds are configured'
          : `available shared org feeds: ${shared.map((feed) => `${feed.id} (${feed.name})`).join(', ')}`;
      throw new ValidationException(
        `feedIds: unknown shared org feed ids: ${unknown.join(', ')}; ${available}. Call feed with action "list" to see shared org feeds.`,
      );
    }
    return feedIds;
  }
}

function parsePostInput(input: FeedsPackPostInput): ParsedPostInput {
  const parsed = PostInputSchema.safeParse({
    title: input.title,
    ...(input.body !== undefined ? { body: input.body } : {}),
    blocks: input.blocks ?? [],
    ...(input.severity !== undefined ? { severity: input.severity } : {}),
    tags: input.tags ?? [],
    attachments: input.attachments ?? [],
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? issue.path.map(String).join('.') : 'post';
    throw new ValidationException(`${path}: ${issue?.message ?? 'invalid feed post'}`);
  }
  return {
    title: parsed.data.title,
    ...(parsed.data.body !== undefined ? { body: parsed.data.body } : {}),
    blocks: parsed.data.blocks,
    ...(parsed.data.severity !== undefined ? { severity: parsed.data.severity } : {}),
    tags: parsed.data.tags,
    attachments: toParsedAttachments(parsed.data.attachments),
  };
}
