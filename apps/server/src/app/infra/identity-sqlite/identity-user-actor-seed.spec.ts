import { describe, expect, test } from 'bun:test';
import { loadUserActorSeeds } from './identity-user-actor-seed.ts';

describe('loadUserActorSeeds', () => {
  test('a partial layout without identityDbPath yields an empty seed', () => {
    expect(loadUserActorSeeds({}, 'org-1')).toEqual([]);
  });
});
