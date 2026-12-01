import { describe, expect, test } from 'bun:test';
import type { RuntimePromptContainer } from 'harnesys';
import {
  WorkspaceContainerPort,
  type WorkspaceContainerRef,
} from '../../domain/process-runtime/workspace-container.port.ts';
import {
  describeOs,
  describeRunContainer,
  externalIpv4,
  hasDockerResolver,
  isDesktopApp,
} from './host-facts.ts';

class FakeContainers extends WorkspaceContainerPort {
  constructor(private readonly facts: RuntimePromptContainer | null) {
    super();
  }

  async ensure(): Promise<WorkspaceContainerRef> {
    throw new Error('not used');
  }

  async release(): Promise<void> {
    throw new Error('not used');
  }

  async reconcile(): Promise<void> {
    throw new Error('not used');
  }

  async probe(): Promise<boolean> {
    return true;
  }

  async describe(): Promise<RuntimePromptContainer | null> {
    return this.facts;
  }
}

const FACTS: RuntimePromptContainer = {
  name: 'harness-ws-abc123',
  image: 'node:22-bookworm',
  dockerDns: true,
  network: {
    name: 'harnesys_default',
    address: '172.20.0.4',
    peers: [{ name: 'harnesys-postgres-1', aliases: ['postgres'], address: '172.20.0.3' }],
  },
};

describe('host facts helpers', () => {
  test('describeOs names the platform families and falls back to the raw pair', () => {
    expect(describeOs('darwin', '25.1.0')).toBe('macOS 25.1.0');
    expect(describeOs('linux', '6.8.0-45')).toBe('Linux 6.8.0-45');
    expect(describeOs('win32', '10.0.22631')).toBe('Windows 10.0.22631');
    expect(describeOs('freebsd', '14.1')).toBe('freebsd 14.1');
  });

  test('externalIpv4 keeps non-internal IPv4 addresses only', () => {
    const addresses = externalIpv4({
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      eth0: [
        { address: '203.0.113.10', family: 'IPv4', internal: false },
        { address: 'fe80::1', family: 'IPv6', internal: false },
      ],
      eth1: [{ address: '10.0.0.5', family: 4, internal: false }],
    });
    expect(addresses).toEqual(['203.0.113.10', '10.0.0.5']);
  });

  test('hasDockerResolver detects the embedded Docker resolver', () => {
    expect(hasDockerResolver('nameserver 8.8.8.8\nnameserver 127.0.0.11\n')).toBe(true);
    expect(hasDockerResolver('nameserver 8.8.8.8\n')).toBe(false);
    expect(hasDockerResolver('')).toBe(false);
  });

  test('isDesktopApp relies on the bundled-assets marker', () => {
    expect(isDesktopApp({ HARNESYS_BUNDLED_ASSETS: '/Applications/Harnesys/assets' })).toBe(true);
    expect(isDesktopApp({})).toBe(false);
  });
});

describe('describeRunContainer', () => {
  test('returns inspected facts for a workspace container', async () => {
    const container = await describeRunContainer(
      new FakeContainers(FACTS),
      '3f9c2b1a4d5e6f70',
      undefined,
    );
    expect(container).toEqual(FACTS);
  });

  test('keeps the workspace container named when inspection fails', async () => {
    const container = await describeRunContainer(
      new FakeContainers(null),
      'abc123def4567890',
      'node:22-bookworm',
    );
    expect(container).toEqual({
      name: 'abc123def456',
      image: 'node:22-bookworm',
      dockerDns: false,
    });
  });
});
