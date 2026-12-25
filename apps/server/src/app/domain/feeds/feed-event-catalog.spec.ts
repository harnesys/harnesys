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
});
