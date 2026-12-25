import { describe, expect, test } from 'bun:test';
import { NotificationKindSchema, NotificationSourceKindSchema } from './notifications.ts';

describe('feed notification kinds', () => {
  test('accept feed as a notification kind and source kind', () => {
    expect(NotificationKindSchema.safeParse('feed').success).toBe(true);
    expect(NotificationSourceKindSchema.safeParse('feed').success).toBe(true);
  });
});
