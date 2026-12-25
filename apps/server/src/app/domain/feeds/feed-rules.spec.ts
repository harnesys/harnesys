import { describe, expect, test } from 'bun:test';
import { FeedEntryFacetsSchema, FeedRuleSchema } from '@harnesys/contracts';
import { emptyFeedRule, matchesFeedRule, normalizeFeedRule } from './feed-rules.ts';

function facets(patch: Partial<ReturnType<typeof baseFacets>> = {}) {
  return FeedEntryFacetsSchema.parse({ ...baseFacets(), ...patch });
}

function baseFacets() {
  return {
    eventType: 'issue.created',
    category: 'issues',
    severity: 'info',
    sourceId: 'source-1',
    boardId: 'board-1',
    workflowId: null,
    agentId: null,
    actorId: null,
    tags: ['bug', 'urgent'],
  };
}

function rule(include: Record<string, string[]>, exclude: Record<string, string[]> = {}) {
  const base = emptyFeedRule();
  return FeedRuleSchema.parse({
    include: { ...base.include, ...include },
    exclude: { ...base.exclude, ...exclude },
  });
}

describe('matchesFeedRule', () => {
  test('non-empty include dimensions are ANDed while values in one dimension are ORed', () => {
    const matcher = rule({
      categories: ['issues', 'workflows'],
      tags: ['bug'],
    });
    expect(matchesFeedRule(matcher, facets())).toBe(true);
    expect(matchesFeedRule(matcher, facets({ category: 'workflows', tags: ['release'] }))).toBe(
      false,
    );
    expect(matchesFeedRule(matcher, facets({ category: 'posts', tags: ['bug'] }))).toBe(false);
  });

  test('empty include accepts every event', () => {
    const matcher = emptyFeedRule();
    expect(matchesFeedRule(matcher, facets())).toBe(true);
    expect(
      matchesFeedRule(
        matcher,
        facets({ eventType: 'workflow.run_settled', category: 'workflows', tags: [] }),
      ),
    ).toBe(true);
  });

  test('exclude always wins over include matches', () => {
    const matcher = rule({ categories: ['issues'] }, { tags: ['urgent'] });
    expect(matchesFeedRule(matcher, facets())).toBe(false);
    expect(matchesFeedRule(matcher, facets({ tags: ['bug'] }))).toBe(true);
  });

  test('matches facet dimensions and normalizes rules', () => {
    const base = emptyFeedRule();
    const matcher = normalizeFeedRule({
      include: {
        ...base.include,
        sourceIds: ['source-1'],
        boardIds: ['board-1'],
        severities: ['info', 'warning'],
        tags: ['bug', 'bug', ' '],
      },
      exclude: base.exclude,
    });
    expect(matcher.include.tags).toEqual(['bug']);
    expect(matchesFeedRule(matcher, facets())).toBe(true);
    expect(matchesFeedRule(matcher, facets({ sourceId: 'source-2' }))).toBe(false);
    expect(matchesFeedRule(matcher, facets({ severity: 'error' }))).toBe(false);
  });
});
