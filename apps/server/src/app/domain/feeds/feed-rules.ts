import type { FeedEntryFacets, FeedRule, FeedRuleMatcher } from '@harnesys/contracts';

export function emptyFeedRule(): FeedRule {
  return {
    include: {
      eventTypes: [],
      categories: [],
      severities: [],
      sourceIds: [],
      boardIds: [],
      workflowIds: [],
      agentIds: [],
      actorIds: [],
      tags: [],
    },
    exclude: {
      eventTypes: [],
      categories: [],
      severities: [],
      sourceIds: [],
      boardIds: [],
      workflowIds: [],
      agentIds: [],
      actorIds: [],
      tags: [],
    },
  };
}

export function normalizeFeedRule(rule: FeedRule): FeedRule {
  return {
    include: normalizeMatcher(rule.include),
    exclude: normalizeMatcher(rule.exclude),
  };
}

function normalizeMatcher(matcher: FeedRuleMatcher): FeedRuleMatcher {
  return {
    eventTypes: unique(matcher.eventTypes),
    categories: unique(matcher.categories),
    severities: unique(matcher.severities),
    sourceIds: unique(matcher.sourceIds),
    boardIds: unique(matcher.boardIds),
    workflowIds: unique(matcher.workflowIds),
    agentIds: unique(matcher.agentIds),
    actorIds: unique(matcher.actorIds),
    tags: unique(matcher.tags),
  };
}

function unique<T extends string>(values: readonly T[]): T[] {
  return [
    ...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0)),
  ] as T[];
}

const FACET_VALUES: {
  [K in keyof FeedRuleMatcher]: (facets: FeedEntryFacets) => readonly string[];
} = {
  eventTypes: (facets) => [facets.eventType],
  categories: (facets) => [facets.category],
  severities: (facets) => [facets.severity],
  sourceIds: (facets) => (facets.sourceId === null ? [] : [facets.sourceId]),
  boardIds: (facets) => (facets.boardId === null ? [] : [facets.boardId]),
  workflowIds: (facets) => (facets.workflowId === null ? [] : [facets.workflowId]),
  agentIds: (facets) => (facets.agentId === null ? [] : [facets.agentId]),
  actorIds: (facets) => (facets.actorId === null ? [] : [facets.actorId]),
  tags: (facets) => facets.tags,
};

const DIMENSIONS = Object.keys(FACET_VALUES) as (keyof FeedRuleMatcher)[];

/**
 * Include dimensions are ANDed across dimensions and ORed within a dimension.
 * A feed with no include values accepts every event. Any matching exclude value
 * always wins. Rules only depend on event facets, never on event-type code.
 */
export function matchesFeedRule(rule: FeedRule, facets: FeedEntryFacets): boolean {
  for (const dimension of DIMENSIONS) {
    const excluded = rule.exclude[dimension];
    if (excluded.length > 0 && intersects(excluded, FACET_VALUES[dimension](facets))) {
      return false;
    }
  }
  for (const dimension of DIMENSIONS) {
    const included = rule.include[dimension];
    if (included.length === 0) {
      continue;
    }
    if (!intersects(included, FACET_VALUES[dimension](facets))) {
      return false;
    }
  }
  return true;
}

function intersects(allowed: readonly string[], actual: readonly string[]): boolean {
  if (actual.length === 0) {
    return false;
  }
  const set = new Set(actual);
  return allowed.some((value) => set.has(value));
}
