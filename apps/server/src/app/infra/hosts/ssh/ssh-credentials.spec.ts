import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SshTransport } from '@harnesys/contracts';
import { secretRef, vaultStorageKey } from '../../../domain/secret/vault-keys.ts';
import {
  ASKPASS_PASSWORD_ENV,
  type SshCredentialSource,
  withMaterializedCredentials,
} from './ssh-credentials.ts';

const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeEnv(secretsMap: Record<string, string>): {
  runDir: string;
  source: SshCredentialSource;
} {
  const runDir = mkdtempSync(join(tmpdir(), 'harnesys-ssh-cred-'));
  dirs.push(runDir);
  return {
    runDir,
    source: {
      layout: { ensureRunDir: () => runDir },
      secrets: { get: async (_orgId, key) => secretsMap[key] ?? null },
    },
  };
}

describe('withMaterializedCredentials', () => {
  test('key with passphrase uses SSH_ASKPASS instead of stripping passphrase to disk', async () => {
    const encryptedKey =
      '-----BEGIN OPENSSH PRIVATE KEY-----\nENCRYPTED-CONTENT\n-----END OPENSSH PRIVATE KEY-----\n';
    const { source } = makeEnv({
      [vaultStorageKey('secret', 'deploy-key')]: encryptedKey,
      [vaultStorageKey('secret', 'deploy-pass')]: 's3cr3t-passphrase',
    });
    const transport: SshTransport = {
      kind: 'ssh',
      host: 'box.example.com',
      port: 22,
      username: 'deploy',
      keepAliveSec: 15,
      auth: {
        method: 'key',
        keyRef: secretRef('deploy-key'),
        passphraseRef: secretRef('deploy-pass'),
      },
    };
    let capturedKeyPath = '';
    let capturedAskpassPath = '';
    let capturedPassFile = '';
    await withMaterializedCredentials(source, 'org-1', transport, async (context) => {
      expect(context.auth.method).toBe('key');
      if (context.auth.method !== 'key') {
        throw new Error('expected key auth');
      }
      capturedKeyPath = context.auth.keyPath;
      capturedAskpassPath = context.auth.askpassPath ?? '';
      capturedPassFile = context.env[ASKPASS_PASSWORD_ENV] ?? '';
      expect(context.env.SSH_ASKPASS).toBe(capturedAskpassPath);
      expect(context.env.SSH_ASKPASS_REQUIRE).toBe('force');
      expect(context.env.DISPLAY).toBe(':0');
      expect(readFileSync(capturedKeyPath, 'utf8')).toBe(encryptedKey);
      expect(readFileSync(capturedPassFile, 'utf8')).toBe('s3cr3t-passphrase\n');
      expect(statSync(capturedKeyPath).mode & 0o777).toBe(0o600);
      expect(statSync(capturedPassFile).mode & 0o777).toBe(0o600);
      expect(statSync(capturedAskpassPath).mode & 0o777).toBe(0o700);
    });
    expect(existsSync(capturedKeyPath)).toBe(false);
    expect(existsSync(capturedAskpassPath)).toBe(false);
    expect(existsSync(capturedPassFile)).toBe(false);
  });

  test('keyFile with passphrase preserves encrypted key file and supplies passphrase via SSH_ASKPASS', async () => {
    const { runDir, source } = makeEnv({
      [vaultStorageKey('secret', 'file-pass')]: 'file-passphrase',
    });
    const sourceKeyPath = join(runDir, 'id_ed25519');
    const encryptedKey =
      '-----BEGIN OPENSSH PRIVATE KEY-----\nENCRYPTED-FILE\n-----END OPENSSH PRIVATE KEY-----\n';
    writeFileSync(sourceKeyPath, encryptedKey, { mode: 0o644 });
    const transport: SshTransport = {
      kind: 'ssh',
      host: 'box.example.com',
      port: 22,
      username: 'deploy',
      keepAliveSec: 15,
      auth: {
        method: 'key-file',
        path: sourceKeyPath,
        passphraseRef: secretRef('file-pass'),
      },
    };
    let capturedKeyPath = '';
    let capturedAskpassPath = '';
    let capturedPassFile = '';
    await withMaterializedCredentials(source, 'org-1', transport, async (context) => {
      expect(context.auth.method).toBe('key');
      if (context.auth.method !== 'key') {
        throw new Error('expected key auth');
      }
      capturedKeyPath = context.auth.keyPath;
      capturedAskpassPath = context.auth.askpassPath ?? '';
      capturedPassFile = context.env[ASKPASS_PASSWORD_ENV] ?? '';
      expect(context.env.SSH_ASKPASS_REQUIRE).toBe('force');
      expect(readFileSync(capturedKeyPath, 'utf8')).toBe(encryptedKey);
      expect(readFileSync(capturedPassFile, 'utf8')).toBe('file-passphrase\n');
      expect(statSync(capturedKeyPath).mode & 0o777).toBe(0o600);
      expect(statSync(capturedPassFile).mode & 0o777).toBe(0o600);
    });
    expect(existsSync(capturedKeyPath)).toBe(false);
    expect(existsSync(capturedAskpassPath)).toBe(false);
    expect(existsSync(capturedPassFile)).toBe(false);
  });
});
