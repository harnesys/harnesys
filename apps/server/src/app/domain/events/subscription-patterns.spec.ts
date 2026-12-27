import { describe, expect, test } from 'bun:test';
import { AddonException } from '../addons/errors.ts';
import { PLATFORM_TRIGGER_OWNER } from '../addons/platform-trigger.ts';
import type { EventCatalogEntry } from './event-catalog.port.ts';
import { assertSubscriptionConfig } from './subscription-patterns.ts';

const CATALOG: EventCatalogEntry[] = [
  { name: 'platform:issues:changed', source: 'platform' },
  { name: 'platform:runs:failed', source: 'platform' },
];

function rejectMessage(config: Record<string, unknown>): string {
  try {
    assertSubscriptionConfig(PLATFORM_TRIGGER_OWNER, config, CATALOG);
  } catch (error) {
    expect(error).toBeInstanceOf(AddonException);
    expect((error as AddonException).status).toBe(422);
    return (error as Error).message;
  }
  throw new Error('expected config to be rejected');
}

describe('assertSubscriptionConfig filters', () => {
  test('accepts equality, value list and glob matchers', () => {
    expect(() =>
      assertSubscriptionConfig(
        PLATFORM_TRIGGER_OWNER,
        {
          events: 'platform:issues:*',
          filters:
            '{"change":"status","changeList":["status","closed"],"fileKind":{"glob":"*.md"},"count":3,"flag":true}',
        },
        CATALOG,
      ),
    ).not.toThrow();
  });

  test('rejects malformed JSON, double encoding and non-object values', () => {
    expect(rejectMessage({ events: 'platform:issues:*', filters: 'not-json' })).toContain(
      'config.filters is not valid JSON',
    );
    expect(rejectMessage({ events: 'platform:issues:*', filters: '"{}"' })).toContain(
      'double encoding',
    );
    expect(rejectMessage({ events: 'platform:issues:*', filters: '[1]' })).toContain(
      'must be a JSON object',
    );
  });

  test('rejects malformed matcher shapes instead of silently skipping them', () => {
    expect(
      rejectMessage({ events: 'platform:issues:*', filters: '{"change":{"nested":1}}' }),
    ).toContain('matcher at "change"');
    expect(
      rejectMessage({ events: 'platform:issues:*', filters: '{"change":{"glob":5}}' }),
    ).toContain('glob must be a non-empty string');
    expect(
      rejectMessage({ events: 'platform:issues:*', filters: '{"change":{"glob":"  "}}' }),
    ).toContain('glob must be a non-empty string');
    expect(rejectMessage({ events: 'platform:issues:*', filters: '{"change":null}' })).toContain(
      'matcher at "change"',
    );
    expect(rejectMessage({ events: 'platform:issues:*', filters: '{"change":[]}' })).toContain(
      'non-empty list',
    );
    expect(
      rejectMessage({ events: 'platform:issues:*', filters: '{"change":[{"glob":"x"}]}' }),
    ).toContain('non-empty list');
    expect(rejectMessage({ events: 'platform:issues:*', filters: '{"  ":"x"}' })).toContain(
      'non-empty dot-paths',
    );
  });
});
