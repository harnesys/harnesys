import { describe, expect, test } from 'bun:test';
import {
  PLATFORM_SUBSCRIPTION_DESCRIPTOR,
  PLATFORM_TRIGGER_OWNER,
} from '../../domain/addons/platform-trigger.ts';
import { platformAddonDetailOf } from './addons-org-views.ts';

describe('platformAddonDetailOf', () => {
  const detail = platformAddonDetailOf('org-1');

  test('serves the sentinel owner as an installed add-on detail', () => {
    expect(detail.orgId).toBe('org-1');
    expect(detail.addonId).toBe(PLATFORM_TRIGGER_OWNER);
    expect(detail.title).toBe('Platform');
    expect(detail.installed).toBe(true);
    expect(detail.enabled).toBe(true);
    expect(detail.connections).toEqual([]);
    expect(detail.capabilities).toEqual([]);
  });

  test('carries the subscription descriptor as a trigger contribution', () => {
    expect(detail.contributions).toHaveLength(1);
    const contribution = detail.contributions[0];
    expect(contribution?.family).toBe('trigger');
    expect(contribution?.descriptor?.kind).toBe(PLATFORM_SUBSCRIPTION_DESCRIPTOR.kind);
    const fields = contribution?.descriptor?.configFields as Array<{
      key: string;
      widget?: { kind: string };
    }>;
    expect(fields.map((field) => [field.key, field.widget?.kind])).toEqual([
      ['events', 'event-patterns'],
      ['filters', 'event-filters'],
    ]);
  });

  test('keeps the descriptor constant as the single source of the config fields', () => {
    const contribution = detail.contributions[0];
    expect(contribution?.descriptor?.limits).toEqual(PLATFORM_SUBSCRIPTION_DESCRIPTOR.limits);
    expect(contribution?.descriptor?.title).toBe(PLATFORM_SUBSCRIPTION_DESCRIPTOR.title);
  });
});
