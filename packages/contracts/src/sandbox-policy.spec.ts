import { expect, test } from 'bun:test';
import {
  DEFAULT_SANDBOX_POLICY,
  optionalSandboxPolicy,
  parseSandboxPolicy,
  resolveSandboxPolicy,
  SandboxPolicySchema,
  sandboxPolicyApplies,
} from './sandbox-policy.ts';

test('defaults to off', () => {
  expect(SandboxPolicySchema.parse({ mode: 'off' })).toEqual({ mode: 'off' });
  expect(parseSandboxPolicy(undefined)).toEqual(DEFAULT_SANDBOX_POLICY);
  expect(parseSandboxPolicy({ mode: 'nope' })).toEqual(DEFAULT_SANDBOX_POLICY);
});

test('os policy accepts known fields and rejects unknown mode or backend', () => {
  expect(
    SandboxPolicySchema.parse({
      mode: 'os',
      backend: 'auto',
      network: 'allow',
      env: 'inherit',
      allowFallback: true,
      writePaths: ['/tmp/a'],
    }),
  ).toMatchObject({ mode: 'os', network: 'allow' });
  expect(SandboxPolicySchema.safeParse({ mode: 'jail' }).success).toBe(false);
  expect(SandboxPolicySchema.safeParse({ mode: 'os', backend: 'firejail' }).success).toBe(false);
  expect(SandboxPolicySchema.safeParse({ mode: 'os', extra: true }).success).toBe(false);
});

test('path lists are capped', () => {
  const tooMany = Array.from({ length: 65 }, (_, i) => `/tmp/p${i}`);
  expect(SandboxPolicySchema.safeParse({ mode: 'os', writePaths: tooMany }).success).toBe(false);
  expect(SandboxPolicySchema.safeParse({ mode: 'os', writePaths: ['/ok'] }).success).toBe(true);
});

test('container isolation ignores OS policy', () => {
  expect(resolveSandboxPolicy({ isolation: 'container', profile: { mode: 'os' } })).toEqual(
    DEFAULT_SANDBOX_POLICY,
  );
  expect(sandboxPolicyApplies('container', { mode: 'os' })).toBe(false);
  expect(sandboxPolicyApplies('host', { mode: 'os' })).toBe(true);
});

test('agent override wins over profile on host', () => {
  expect(
    resolveSandboxPolicy({
      isolation: 'host',
      profile: { mode: 'os' },
      agent: { mode: 'off' },
    }),
  ).toEqual({ mode: 'off' });
  expect(
    resolveSandboxPolicy({
      isolation: 'host',
      profile: { mode: 'off' },
      agent: { mode: 'os', network: 'allow' },
    }),
  ).toEqual({ mode: 'os', network: 'allow' });
});

test('missing agent policy inherits the profile', () => {
  expect(
    resolveSandboxPolicy({
      isolation: 'host',
      profile: { mode: 'os', network: 'deny' },
      agent: null,
    }),
  ).toEqual({ mode: 'os', network: 'deny' });
  expect(optionalSandboxPolicy(undefined)).toBeNull();
  expect(optionalSandboxPolicy(null)).toBeNull();
  expect(optionalSandboxPolicy({ mode: 'os' })).toEqual({ mode: 'os' });
});
