import type {
  CreateFeedBody,
  FeedRule,
  FeedRuleMatcher,
  FeedSeverity,
  FeedVisibility,
} from '@harnesys/contracts';
import { emptyFeedRule } from '../../domain/feeds/feed-rules.ts';

export function facetsOf(
  eventType: string,
  category: string,
  severity: FeedSeverity,
  extra: Partial<{
    sourceId: string | null;
    boardId: string | null;
    workflowId: string | null;
    agentId: string | null;
    actorId: string | null;
    tags: string[];
  }> = {},
) {
  return {
    eventType,
    category,
    severity,
    sourceId: null,
    boardId: null,
    workflowId: null,
    agentId: null,
    actorId: null,
    tags: [],
    ...extra,
  };
}

export function ruleWith(
  include: Partial<FeedRuleMatcher>,
  exclude: Partial<FeedRuleMatcher> = {},
) {
  const base = emptyFeedRule();
  return { include: { ...base.include, ...include }, exclude: { ...base.exclude, ...exclude } };
}

export function feedBody(
  visibility: FeedVisibility,
  rules: FeedRule,
  name = 'Feed',
): CreateFeedBody {
  return { name, description: '', icon: 'rss', visibility, rules };
}
