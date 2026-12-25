import { randomUUID } from 'node:crypto';
import { Injectable, ValidationException } from '@harnesys/brix';
import type {
  FeedActorKind,
  FeedBlock,
  FeedEntryFacets,
  FeedEntryRefs,
  FeedSeverity,
} from '@harnesys/contracts';
import { FeedEntryFacetsSchema, FeedEntryRefsSchema } from '@harnesys/contracts';
import type { FeedEntryRecord } from '../../domain/feeds/feed.ts';
import { feedEventDescriptor } from '../../domain/feeds/feed-event-catalog.ts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { matchesFeedRule } from '../../domain/feeds/feed-rules.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';

export interface PublishFeedEntryRequest {
  orgId: string;
  actorId: string | null;
  actorKind: FeedActorKind;
  actorLabel: string;
  eventType: string;
  title: string;
  body?: string;
  blocks?: FeedBlock[];
  severity?: FeedSeverity;
  tags?: string[];
  facets?: Partial<
    Pick<FeedEntryFacets, 'sourceId' | 'boardId' | 'workflowId' | 'agentId' | 'actorId'>
  >;
  refs?: Partial<FeedEntryRefs>;
  occurredAt?: string;
  dedupeKey?: string;
  targetFeedIds?: readonly string[];
}

export interface PublishFeedEntryResult {
  entryId: string;
  created: boolean;
  deliveredFeedIds: string[];
}

@Injectable()
export class PublishFeedEntryUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: PublishFeedEntryRequest): Promise<PublishFeedEntryResult> {
    const descriptor = feedEventDescriptor(request.eventType);
    if (descriptor === undefined) {
      throw new ValidationException(`unknown feed event type: ${request.eventType}`);
    }
    const severity = request.severity ?? descriptor.severity;
    const refs = FeedEntryRefsSchema.parse(request.refs ?? {});
    const facets = buildFacets(descriptor.type, descriptor.category, severity, request, refs);
    const feedIds = await this.resolveFeedIds(request, facets);
    const targeted = request.targetFeedIds !== undefined ? feedIds : [];
    const now = new Date().toISOString();
    const entry: FeedEntryRecord = {
      orgId: request.orgId,
      id: randomUUID(),
      eventType: descriptor.type,
      category: descriptor.category,
      title: request.title,
      body: request.body ?? '',
      blocks: request.blocks ?? [],
      severity,
      facets,
      refs,
      actorId: request.actorId,
      actorKind: request.actorKind,
      actorLabel: request.actorLabel,
      targetFeedIds: targeted,
      dedupeKey: request.dedupeKey ?? randomUUID(),
      occurredAt: request.occurredAt ?? now,
      createdAt: now,
      attachments: [],
    };
    const result = await this.store.appendEntry({ entry, feedIds });
    if (result.created && result.deliveredFeedIds.length > 0) {
      for (const feedId of result.deliveredFeedIds) {
        this.notifier.changed({
          orgId: request.orgId,
          reason: 'entry-created',
          feedId,
          entryId: result.entry.id,
        });
      }
    }
    return {
      entryId: result.entry.id,
      created: result.created,
      deliveredFeedIds: result.deliveredFeedIds,
    };
  }

  private async resolveFeedIds(
    request: PublishFeedEntryRequest,
    facets: FeedEntryFacets,
  ): Promise<string[]> {
    const feeds = await this.store.listAllFeeds(request.orgId);
    if (request.targetFeedIds !== undefined) {
      const targets = new Set(request.targetFeedIds);
      return feeds.filter((feed) => targets.has(feed.id)).map((feed) => feed.id);
    }
    return feeds.filter((feed) => matchesFeedRule(feed.rules, facets)).map((feed) => feed.id);
  }
}

function buildFacets(
  eventType: string,
  category: string,
  severity: FeedSeverity,
  request: PublishFeedEntryRequest,
  refs: FeedEntryRefs,
): FeedEntryFacets {
  return FeedEntryFacetsSchema.parse({
    eventType,
    category,
    severity,
    sourceId: request.facets?.sourceId ?? refs.sourceId,
    boardId: request.facets?.boardId ?? refs.boardId,
    workflowId: request.facets?.workflowId ?? refs.workflowId,
    agentId: request.facets?.agentId ?? null,
    actorId: request.facets?.actorId ?? request.actorId,
    tags: uniqueNonEmpty(request.tags ?? []),
  });
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))];
}
