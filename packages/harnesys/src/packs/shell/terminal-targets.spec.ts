import { describe, expect, test } from 'bun:test';
import {
  resolveRegistryTarget,
  sshAskGate,
  TOOL_TARGET_KINDS,
  TOOL_TARGET_SCHEMA,
  toRegistryTarget,
} from './terminal-targets.ts';

describe('toRegistryTarget kinds', () => {
  test('host and undefined resolve to the local machine', () => {
    expect(toRegistryTarget(undefined)).toBeUndefined();
    expect(toRegistryTarget({ kind: 'host' })).toBeUndefined();
  });

  test('an unknown kind names itself and lists the valid kinds', () => {
    expect(() => toRegistryTarget({ kind: 'local' } as never)).toThrow(
      `unknown target kind "local", valid kinds: ${TOOL_TARGET_KINDS.join(' | ')}`,
    );
  });

  test('ssh without host keeps the ssh-specific message', () => {
    expect(() => toRegistryTarget({ kind: 'ssh' })).toThrow('ssh target requires host');
  });

  test('the shared schema enumerates the kinds it accepts', () => {
    const kind = TOOL_TARGET_SCHEMA.properties?.kind as { enum?: string[] };
    expect(kind?.enum).toEqual([...TOOL_TARGET_KINDS]);
  });
});

describe('resolveRegistryTarget registered hosts', () => {
  test('a registered name resolves to the saved transport and control path', async () => {
    const target = await resolveRegistryTarget({ kind: 'ssh', host: ' rig ' }, async (name) =>
      name === 'rig'
        ? {
            host: '10.0.0.5',
            user: 'deploy',
            port: 2222,
            controlPath: '/run/ssh/abc.sock',
            name: 'rig',
          }
        : undefined,
    );
    expect(target).toEqual({
      kind: 'ssh',
      host: '10.0.0.5',
      user: 'deploy',
      port: 2222,
      controlPath: '/run/ssh/abc.sock',
    });
  });

  test('an unknown name stays verbatim', async () => {
    const target = await resolveRegistryTarget(
      { kind: 'ssh', host: 'unknown.example', user: 'me', port: 2200 },
      async () => undefined,
    );
    expect(target).toEqual({ kind: 'ssh', host: 'unknown.example', user: 'me', port: 2200 });
  });

  test('a resolver failure surfaces instead of falling back to an ad-hoc host', async () => {
    await expect(
      resolveRegistryTarget({ kind: 'ssh', host: 'rig' }, async () => {
        throw new Error('authentication failed for registered host');
      }),
    ).rejects.toThrow('authentication failed for registered host');
  });

  test('the ssh-host gate receives the raw connection name', async () => {
    const seen: string[] = [];
    const ask = await sshAskGate('rig', {
      sshHostApproved: (host) => {
        seen.push(host);
        return false;
      },
    });
    expect(ask).toEqual({ decision: 'ask' });
    expect(seen).toEqual(['rig']);
    expect(await sshAskGate('rig', { sshHostApproved: (host) => host === 'rig' })).toBeUndefined();
  });
});
