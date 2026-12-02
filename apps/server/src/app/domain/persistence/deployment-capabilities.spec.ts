import { describe, expect, test } from 'bun:test';
import { describeDeploymentCapabilities } from './deployment-capabilities.ts';

describe('deployment capabilities', () => {
  test('sqlite mode reports every feature group as available', () => {
    const capabilities = describeDeploymentCapabilities('sqlite');

    expect(capabilities.storageMode).toBe('sqlite');
    expect(capabilities.groups).toHaveLength(4);
    expect(capabilities.groups.every((group) => group.status === 'available')).toBe(true);
    expect(capabilities.groups.map((group) => group.id)).toContain('org-data');
  });

  test('postgres mode names the unconverted org domains as unsupported', () => {
    const capabilities = describeDeploymentCapabilities('postgres');

    expect(capabilities.storageMode).toBe('postgres');
    expect(capabilities.groups.length).toBeGreaterThan(0);
    const orgData = capabilities.groups.find((group) => group.id === 'org-data');
    expect(orgData?.status).toBe('unsupported');
    expect(orgData?.detail).toContain('SQLite');
    const identity = capabilities.groups.find((group) => group.id === 'identity');
    expect(identity?.status).toBe('available');
    const machine = capabilities.groups.find((group) => group.id === 'machine-settings');
    expect(machine?.status).toBe('available');
  });
});
