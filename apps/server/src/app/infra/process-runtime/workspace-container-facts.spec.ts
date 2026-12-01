import { describe, expect, test } from 'bun:test';
import { parseContainerInspect, parseNetworkPeers } from './workspace-container-facts.ts';

const SELF_ID = '3f9c2b1a4d5e6f708192a3b4c5d6e7f809a1b2c3';

const INSPECT = JSON.stringify([
  {
    Id: SELF_ID,
    Name: '/harness-ws-abc123',
    Config: { Image: 'node:22-bookworm' },
    NetworkSettings: { Networks: { harnesys_default: { IPAddress: '172.20.0.4' } } },
  },
]);

const NETWORK = JSON.stringify([
  {
    Containers: {
      [SELF_ID]: {
        Name: 'harness-ws-abc123',
        IPv4Address: '172.20.0.4/16',
        Aliases: ['harness-ws-abc123'],
      },
      bbbb: {
        Name: 'harnesys-postgres-1',
        IPv4Address: '172.20.0.3/16',
        Aliases: ['postgres', 'db'],
      },
      aaaa: { Name: 'harnesys-redis-1', IPv4Address: '172.20.0.5/16', Aliases: [] },
    },
  },
]);

describe('workspace-container-facts', () => {
  test('inspect parsing keeps name, image, network and own address', () => {
    expect(parseContainerInspect(INSPECT)).toEqual({
      id: SELF_ID,
      name: 'harness-ws-abc123',
      image: 'node:22-bookworm',
      networkName: 'harnesys_default',
      networkAddress: '172.20.0.4',
    });
  });

  test('inspect parsing returns null on junk or missing id', () => {
    expect(parseContainerInspect('not json')).toBeNull();
    expect(parseContainerInspect(JSON.stringify([{ Name: '/x' }]))).toBeNull();
  });

  test('network parsing drops self, strips the mask and keeps service aliases', () => {
    expect(parseNetworkPeers(NETWORK, SELF_ID)).toEqual([
      { name: 'harnesys-postgres-1', aliases: ['postgres', 'db'], address: '172.20.0.3' },
      { name: 'harnesys-redis-1', aliases: [], address: '172.20.0.5' },
    ]);
    expect(parseNetworkPeers('{}', SELF_ID)).toEqual([]);
    expect(parseNetworkPeers('[[', SELF_ID)).toBeNull();
  });
});
