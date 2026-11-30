import { describe, expect, test } from 'bun:test';
import {
  hostKeyFingerprint,
  hostToken,
  knownHostsContent,
  parseKeyscanOutput,
} from './host-key-format.ts';

const ED25519 = 'AAAAC3NzaC1lZDI1NTE5AAAAILFTIy2PNgKSrDZrNGoz6Go8myyGVA4mjUoeYA/gL2+e';
const FINGERPRINT = 'SHA256:41tbJVMgEQFHrCxY76SfnjSJoS4cDZ8Di1/qRyrHHpU';

describe('hostKeyFingerprint', () => {
  test('matches ssh-keygen SHA256 output without padding', () => {
    expect(hostKeyFingerprint(ED25519)).toBe(FINGERPRINT);
  });

  test('rejects malformed key blobs', () => {
    expect(hostKeyFingerprint('not base64!')).toBeNull();
    expect(hostKeyFingerprint('')).toBeNull();
  });
});

describe('parseKeyscanOutput', () => {
  test('skips comments and dedupes', () => {
    const output = [
      '# 127.0.0.1:2299 SSH-2.0-OpenSSH_9.9',
      `[127.0.0.1]:2299 ssh-ed25519 ${ED25519}`,
      `[127.0.0.1]:2299 ssh-ed25519 ${ED25519}`,
      '',
    ].join('\n');
    const keys = parseKeyscanOutput(output);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toEqual({
      algorithm: 'ssh-ed25519',
      fingerprint: FINGERPRINT,
      publicKey: `ssh-ed25519 ${ED25519}`,
    });
  });

  test('drops lines without a usable key', () => {
    expect(parseKeyscanOutput('[h]:22 ssh-rsa !!!\nbroken\n')).toEqual([]);
  });
});

describe('known_hosts materialization', () => {
  test('port 22 uses the bare host token', () => {
    expect(hostToken('example.com', 22)).toBe('example.com');
    expect(hostToken('example.com', 2299)).toBe('[example.com]:2299');
  });

  test('content lines carry the token and the public key', () => {
    const content = knownHostsContent('127.0.0.1', 2299, [
      { algorithm: 'ssh-ed25519', fingerprint: FINGERPRINT, publicKey: `ssh-ed25519 ${ED25519}` },
    ]);
    expect(content).toBe(`[127.0.0.1]:2299 ssh-ed25519 ${ED25519}\n`);
  });

  test('an empty key list produces no file content', () => {
    expect(knownHostsContent('example.com', 22, [])).toBe('');
  });
});
