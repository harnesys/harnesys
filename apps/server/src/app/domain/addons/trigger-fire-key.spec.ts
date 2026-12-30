import { describe, expect, test } from 'bun:test';
import { triggerFireClientEventId, triggerInstanceIdOfClientEventId } from './trigger-fire-key.ts';

describe('trigger fire client event ids', () => {
  test('round-trips an instance key and run key with colons', () => {
    const id = triggerFireClientEventId('org-1/inst-1', 'inst:thread:message');
    expect(id).toBe('trigger-fire:org-1/inst-1:inst:thread:message');
    expect(triggerInstanceIdOfClientEventId(id)).toBe('org-1/inst-1');
  });

  test('ignores non-trigger client event ids', () => {
    expect(triggerInstanceIdOfClientEventId('queue:item-1')).toBeUndefined();
    expect(triggerInstanceIdOfClientEventId(null)).toBeUndefined();
  });
});
