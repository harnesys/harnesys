import { describe, expect, test } from 'bun:test';
import type { ToolContext } from '../../ports/tools.ts';
import { hostsListTool, type RemoteHostEntry } from './hosts-list.ts';

const ctx: ToolContext = { cwd: '/run', paths: { allow: [] } };

describe('hosts_list', () => {
  test('returns an empty inventory as an empty list', async () => {
    const result = await hostsListTool(() => []).execute({}, ctx);
    expect(result).toEqual({ hosts: [] });
  });

  test('returns registered hosts with their names and fleet flags', async () => {
    const entry: RemoteHostEntry = {
      name: 'WSO VPS',
      host: '178.172.244.89',
      port: 22,
      username: 'root',
      state: 'connected',
      fleetNode: false,
    };
    const result = await hostsListTool(() => [entry]).execute({}, ctx);
    expect(result).toEqual({ hosts: [entry] });
  });
});
