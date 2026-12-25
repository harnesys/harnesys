import { describe, expect, test } from 'bun:test';
import {
  addMatcherValue,
  countMatcherValues,
  describeFeedRule,
  emptyFeedMatcher,
  emptyFeedRule,
  normalizeFeedRule,
  removeMatcherValue,
  setMatcherValues,
  toggleMatcherValue,
} from './feed-rules-helpers';

describe('feed rule helpers', () => {
  test('normalizes missing and duplicate matcher values', () => {
    const rule = normalizeFeedRule({
      include: {
        ...emptyFeedMatcher(),
        eventTypes: ['issue.created', ' issue.created ', ''],
        severities: ['warning', 'warning'],
        tags: ['ops', 'ops'],
      },
    });
    expect(rule.include.eventTypes).toEqual(['issue.created']);
    expect(rule.include.severities).toEqual(['warning']);
    expect(rule.include.tags).toEqual(['ops']);
    expect(rule.include.agentIds).toEqual([]);
    expect(rule.exclude.actorIds).toEqual([]);
  });

  test('toggles, sets, adds and removes values immutably', () => {
    const base = emptyFeedRule().include;
    const toggled = toggleMatcherValue(base, 'sourceIds', 'src-1');
    expect(toggled.sourceIds).toEqual(['src-1']);
    expect(base.sourceIds).toEqual([]);
    expect(toggleMatcherValue(toggled, 'sourceIds', 'src-1').sourceIds).toEqual([]);
    expect(setMatcherValues(toggled, 'categories', ['issues', 'issues']).categories).toEqual([
      'issues',
    ]);
    const added = addMatcherValue(toggled, 'tags', '  ops  ');
    expect(added.tags).toEqual(['ops']);
    expect(removeMatcherValue(added, 'tags', 'ops').tags).toEqual([]);
    expect(addMatcherValue(toggled, 'severities', 'bogus').severities).toEqual([]);
    expect(toggleMatcherValue(toggled, 'severities', 'error').severities).toEqual(['error']);
  });

  test('describes rules and counts active values', () => {
    expect(describeFeedRule(emptyFeedRule())).toBe('All activity');
    expect(countMatcherValues(emptyFeedRule().include)).toBe(0);
    const rule = normalizeFeedRule({
      include: {
        ...emptyFeedMatcher(),
        eventTypes: ['issue.created', 'workflow.run_settled'],
        severities: ['error'],
      },
      exclude: { ...emptyFeedMatcher(), tags: ['noise'] },
    });
    expect(countMatcherValues(rule.include)).toBe(3);
    const summary = describeFeedRule(rule, [
      {
        type: 'issue.created',
        title: 'Issue created',
        description: '',
        category: 'issues',
        severity: 'info',
      },
      {
        type: 'workflow.run_settled',
        title: 'Workflow run finished',
        description: '',
        category: 'workflows',
        severity: 'info',
      },
    ]);
    expect(summary).toContain('Issue created, Workflow run finished');
    expect(summary).toContain('Severity: 1');
    expect(summary).toContain('1 excluded');
  });
});
