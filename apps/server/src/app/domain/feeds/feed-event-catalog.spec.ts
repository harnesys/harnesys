import { describe, expect, test } from 'bun:test';
import { FeedRuleSchema } from '@harnesys/contracts';
import {
  FEED_EVENT_CATALOG,
  FEED_EVENT_CATEGORIES,
  FEED_TEMPLATES,
  feedEventCategory,
  feedEventDescriptor,
} from './feed-event-catalog.ts';

describe('feed event catalog', () => {
  test('descriptors reference known categories and have unique event types', () => {
    const categories = new Set(FEED_EVENT_CATEGORIES.map((category) => category.id));
    const types = FEED_EVENT_CATALOG.map((descriptor) => descriptor.type);
    expect(new Set(types).size).toBe(types.length);
    for (const descriptor of FEED_EVENT_CATALOG) {
      expect(categories.has(descriptor.category), descriptor.type).toBe(true);
      expect(feedEventDescriptor(descriptor.type)).toEqual(descriptor);
      expect(feedEventCategory(descriptor.category)?.id).toBe(descriptor.category);
    }
  });

  test('templates have valid rules and reference known event types', () => {
    const knownTypes = new Set(FEED_EVENT_CATALOG.map((descriptor) => descriptor.type));
    for (const template of FEED_TEMPLATES) {
      const parsed = FeedRuleSchema.parse(template.rules);
      for (const eventType of [...parsed.include.eventTypes, ...parsed.exclude.eventTypes]) {
        expect(knownTypes.has(eventType), `${template.id}: ${eventType}`).toBe(true);
      }
    }
  });

  test('approval, escalation, eval and health descriptors are registered with templates', () => {
    const expected: Record<string, { category: string; severity: string }> = {
      'approval.requested': { category: 'approvals', severity: 'warning' },
      'approval.decided': { category: 'approvals', severity: 'success' },
      'approval.cancelled': { category: 'approvals', severity: 'warning' },
      'escalation.fired': { category: 'escalations', severity: 'warning' },
      'eval.run_settled': { category: 'evals', severity: 'info' },
      'eval.verdict_updated': { category: 'evals', severity: 'info' },
      'eval.bench_deleted': { category: 'evals', severity: 'warning' },
      'system.host_status_changed': { category: 'health', severity: 'info' },
      'system.node_status_changed': { category: 'health', severity: 'info' },
      'digest.daily': { category: 'digests', severity: 'info' },
    };
    for (const [type, expectedDescriptor] of Object.entries(expected)) {
      const descriptor = feedEventDescriptor(type);
      expect(descriptor, type).toMatchObject(expectedDescriptor);
      expect(descriptor?.title.length).toBeGreaterThan(0);
      expect(descriptor?.description.length).toBeGreaterThan(0);
      expect(feedEventCategory(descriptor?.category ?? '')).toBeDefined();
    }
    const templateIds = new Set(FEED_TEMPLATES.map((template) => template.id));
    for (const id of ['approvals', 'eval-lab', 'system-health', 'daily-digest']) {
      expect(templateIds.has(id), id).toBe(true);
    }
  });
});
