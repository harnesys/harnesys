import { describe, expect, test } from 'bun:test';
import {
  hostProtectionDirty,
  hostProtectionFieldsOf,
  profileDetailsPatch,
  sandboxPolicyOf,
} from './profile-sandbox-fields.ts';

describe('profile sandbox fields', () => {
  test('round-trips OS policy and omits sandboxPolicy when isolation is container', () => {
    const stored = {
      mode: 'os' as const,
      network: 'allow' as const,
      env: 'inherit' as const,
      allowFallback: true,
      writePaths: ['/extra/write'],
    };
    const fields = hostProtectionFieldsOf(stored);
    expect(sandboxPolicyOf(fields)).toEqual(stored);
    expect(hostProtectionDirty(fields, stored)).toBe(false);
    expect(hostProtectionDirty(hostProtectionFieldsOf({ mode: 'os' }), { mode: 'os' })).toBe(false);

    expect(
      profileDetailsPatch({
        name: 'Local',
        isolation: 'container',
        dockerImage: '',
        sandboxFields: fields,
      }).sandboxPolicy,
    ).toBeUndefined();
    expect(
      profileDetailsPatch({
        name: 'Local',
        isolation: 'host',
        dockerImage: '',
        sandboxFields: fields,
      }).sandboxPolicy,
    ).toEqual(stored);
  });
});
