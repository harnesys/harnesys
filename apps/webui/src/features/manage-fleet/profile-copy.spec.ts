import { describe, expect, test } from 'bun:test';
import type { ExecutionProfileListItem } from '@harnesys/contracts';
import { profileIsolationDescription, profileOsSandboxActive } from './profile-copy.ts';

function profile(overrides: Partial<ExecutionProfileListItem> = {}): ExecutionProfileListItem {
  return {
    id: 'local',
    orgId: 'org-1',
    name: 'Local',
    system: true,
    nodeIds: [],
    isolation: 'host',
    dockerImage: null,
    sandboxPolicy: { mode: 'off' },
    isDefault: true,
    ...overrides,
  };
}

describe('profileIsolationDescription', () => {
  test('describes host unrestricted, host OS sandbox, and container profiles', () => {
    expect(profileIsolationDescription(profile())).toBe(
      'Runs execute directly on the host without container isolation between runs.',
    );
    expect(profileOsSandboxActive(profile())).toBe(false);

    const sandboxed = profile({ sandboxPolicy: { mode: 'os' } });
    expect(profileIsolationDescription(sandboxed)).toBe(
      'Runs on the host inside the OS sandbox (writes stay in the workspace).',
    );
    expect(profileOsSandboxActive(sandboxed)).toBe(true);

    const container = profile({
      isolation: 'container',
      dockerImage: 'node:22-bookworm',
      sandboxPolicy: { mode: 'os' },
    });
    expect(profileIsolationDescription(container)).toBe(
      'Each run gets a Docker workspace on the host using node:22-bookworm.',
    );
    expect(profileOsSandboxActive(container)).toBe(false);
  });
});
