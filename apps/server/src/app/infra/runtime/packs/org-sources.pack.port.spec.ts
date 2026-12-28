import { describe, expect, test } from 'bun:test';
import { createSourceHostNames } from './org-sources.pack.port.ts';

describe('createSourceHostNames', () => {
  test('resolves the local machine host even when the node registry has no row for it', async () => {
    const hostNames = createSourceHostNames({
      machineConfig: {
        get: () => ({ id: 'local-host', name: 'Workstation', listen: '', token: '' }),
      },
      nodes: {
        list: async () => [],
        findByName: async () => null,
      },
      connections: { list: async () => [] },
    });
    expect(await hostNames.hosts('org-1')).toEqual(new Map([['local-host', 'Workstation']]));
    expect(await hostNames.findHostId('org-1', 'Workstation')).toBe('local-host');
  });
});
