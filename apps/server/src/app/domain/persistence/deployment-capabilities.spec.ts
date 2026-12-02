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

  test('postgres mode reports every feature group as available', () => {
    const capabilities = describeDeploymentCapabilities('postgres');

    expect(capabilities.storageMode).toBe('postgres');
    expect(capabilities.groups).toHaveLength(4);
    expect(capabilities.groups.every((group) => group.status === 'available')).toBe(true);
    const orgData = capabilities.groups.find((group) => group.id === 'org-data');
    expect(orgData?.status).toBe('available');
    expect(orgData?.detail).toContain('Postgres');
    expect(orgData?.detail).toContain('data.db');
    const identity = capabilities.groups.find((group) => group.id === 'identity');
    expect(identity?.status).toBe('available');
    const machine = capabilities.groups.find((group) => group.id === 'machine-settings');
    expect(machine?.status).toBe('available');
  });
});
