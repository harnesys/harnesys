import { afterEach, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@harnesys/brix';
import { type AppConfig, AppConfigSchema } from '../../../config.schema.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  isValidVapidPrivateKey,
  isValidVapidPublicKey,
} from '../../domain/notifications/push-keys.ts';
import { PushVapidConfigurationException } from '../../domain/notifications/push-vapid.error.ts';
import {
  generateVapidKeys,
  PUSH_VAPID_DEFAULT_SUBJECT,
  PUSH_VAPID_FILE,
  PushVapidKeyManager,
} from './push-vapid-key-manager.ts';

class CapturingLogger extends Logger {
  readonly lines: string[] = [];

  child(): Logger {
    return this;
  }

  info(obj: object, msg: string): void {
    this.lines.push(JSON.stringify({ level: 'info', obj, msg }));
  }

  debug(obj: object, msg: string): void {
    this.lines.push(JSON.stringify({ level: 'debug', obj, msg }));
  }

  warn(obj: object, msg: string): void {
    this.lines.push(JSON.stringify({ level: 'warn', obj, msg }));
  }

  error(obj: object, msg: string): void {
    this.lines.push(JSON.stringify({ level: 'error', obj, msg }));
  }
}

class TempLayout extends HostFsLayoutPort {
  constructor(readonly root: string) {
    super();
  }

  home(): string {
    return this.root;
  }
  configPath(): string {
    return join(this.root, 'config.json');
  }
  machinePath(): string {
    return join(this.root, 'machine.json');
  }
  machineDbPath(): string {
    return join(this.root, 'machine.db');
  }
  identityDbPath(): string {
    return join(this.root, 'identity.db');
  }
  marketplacesDir(): string {
    return join(this.root, 'marketplaces');
  }
  marketplaceInstallPath(id: string): string {
    return join(this.root, 'marketplaces', id);
  }
  orgDir(orgId: string): string {
    return join(this.root, 'orgs', orgId);
  }
  orgDbPath(orgId: string): string {
    return join(this.orgDir(orgId), 'org.db');
  }
  orgDataDir(orgId: string): string {
    return join(this.root, 'data', 'orgs', orgId);
  }
  orgSourcesDir(orgId: string): string {
    return join(this.root, 'data', 'orgs', orgId, 'sources');
  }
  orgWorkspaceSourcePath(orgId: string): string {
    return join(this.orgSourcesDir(orgId), 'Workspace');
  }
  skillsDir(orgId: string): string {
    return join(this.orgDir(orgId), 'skills');
  }
  systemSkillsDir(): string {
    return join(this.root, 'skills');
  }
  hostAgentSkillsDir(): string {
    return join(this.root, 'host-skills');
  }
  orgSettingsPath(orgId: string): string {
    return join(this.orgDir(orgId), 'settings.json');
  }
  skillsStagingDir(orgId: string): string {
    return join(this.root, 'data', 'orgs', orgId, 'skills-staging');
  }
  mcpConfigPath(orgId: string): string {
    return join(this.orgDir(orgId), 'mcp.json');
  }
  pluginsDir(orgId: string): string {
    return join(this.orgDir(orgId), 'plugins');
  }
  pluginsDataDir(_orgId: string): string {
    return join(this.root, 'plugins-data');
  }
  lspConfigPath(orgId: string): string {
    return join(this.orgDir(orgId), 'lsp.json');
  }
  threadDir(orgId: string, threadId: string): string {
    return join(this.orgDir(orgId), 'threads', threadId);
  }
  nodesDir(): string {
    return join(this.root, 'nodes');
  }
  nodeIdentityPath(orgId: string): string {
    return join(this.root, 'nodes', `${orgId}.json`);
  }
  runDir(): string {
    return join(this.root, 'run');
  }
  ensureHome(): void {
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
  }
  ensureMarketplacesDir(): string {
    this.ensureHome();
    return this.marketplacesDir();
  }
  ensureOrgDir(orgId: string): void {
    mkdirSync(this.orgDir(orgId), { recursive: true });
  }
  ensureOrgDataDir(orgId: string): void {
    mkdirSync(this.orgDataDir(orgId), { recursive: true });
  }
  ensureOrgSourcesDir(orgId: string): string {
    mkdirSync(this.orgSourcesDir(orgId), { recursive: true });
    return this.orgSourcesDir(orgId);
  }
  ensureOrgWorkspaceSource(orgId: string): string {
    mkdirSync(this.orgWorkspaceSourcePath(orgId), { recursive: true });
    return this.orgWorkspaceSourcePath(orgId);
  }
  ensureSkillsDir(orgId: string): string {
    mkdirSync(this.skillsDir(orgId), { recursive: true });
    return this.skillsDir(orgId);
  }
  ensurePluginsDir(orgId: string): string {
    mkdirSync(this.pluginsDir(orgId), { recursive: true });
    return this.pluginsDir(orgId);
  }
  ensureThreadDir(orgId: string, threadId: string): string {
    mkdirSync(this.threadDir(orgId, threadId), { recursive: true });
    return this.threadDir(orgId, threadId);
  }
  ensureNodesDir(): void {
    mkdirSync(this.nodesDir(), { recursive: true });
  }
  ensureRunDir(): string {
    mkdirSync(this.runDir(), { recursive: true });
    return this.runDir();
  }
  removeOrgDir(orgId: string): void {
    rmSync(this.orgDir(orgId), { recursive: true, force: true });
  }
  removeOrgDataDir(orgId: string): void {
    rmSync(this.orgDataDir(orgId), { recursive: true, force: true });
  }
}

function configFor(
  layout: TempLayout,
  overrides: {
    subject?: string;
    publicKey?: string;
    privateKey?: string;
    publicUrl?: string;
  } = {},
): AppConfig {
  return AppConfigSchema.parse({
    server: { host: '127.0.0.1', port: 47581, api: { prefix: 'api' } },
    app: { name: 'Harnesys', version: '0.1.0' },
    harnesys: {
      home: layout.root,
      publicUrl: overrides.publicUrl ?? '',
      push: {
        subject: overrides.subject ?? '',
        publicKey: overrides.publicKey ?? '',
        privateKey: overrides.privateKey ?? '',
      },
    },
  });
}

function buildManager(
  layout: TempLayout,
  configOptions: Parameters<typeof configFor>[1] = {},
): { manager: PushVapidKeyManager; log: CapturingLogger } {
  const log = new CapturingLogger();
  const manager = new PushVapidKeyManager(configFor(layout, configOptions), layout, log);
  return { manager, log };
}

async function expectBootRejects(manager: PushVapidKeyManager): Promise<void> {
  await expect(manager.onModuleInit()).rejects.toThrow(PushVapidConfigurationException);
}

function writeKeyFile(path: string, publicKey: string, privateKey: string): void {
  writeFileSync(path, JSON.stringify({ publicKey, privateKey }), { mode: 0o600 });
}

describe('PushVapidKeyManager', () => {
  const layouts: TempLayout[] = [];

  function tempLayout(): TempLayout {
    const layout = new TempLayout(crypto.randomUUID());
    layout.ensureHome();
    layouts.push(layout);
    return layout;
  }

  afterEach(() => {
    for (const layout of layouts.splice(0)) {
      rmSync(layout.root, { recursive: true, force: true });
    }
  });

  test('rejects a partial env key pair at boot without logging key material', async () => {
    const layout = tempLayout();
    const pair = await generateVapidKeys();
    const onlyPublic = buildManager(layout, { publicKey: pair.publicKey });
    await expect(onlyPublic.manager.onModuleInit()).rejects.toThrow(
      PushVapidConfigurationException,
    );
    await expect(onlyPublic.manager.onModuleInit()).rejects.toThrow('must be set together');
    expect(onlyPublic.log.lines.join('\n')).not.toContain(pair.publicKey);
    const onlyPrivate = buildManager(layout, { privateKey: pair.privateKey });
    await expect(onlyPrivate.manager.onModuleInit()).rejects.toThrow('must be set together');
    expect(onlyPrivate.log.lines.join('\n')).not.toContain(pair.privateKey);
  });

  test('rejects invalid env key lengths', async () => {
    const layout = tempLayout();
    const pair = await generateVapidKeys();
    const badPublic = buildManager(layout, {
      publicKey: 'not-a-valid-key',
      privateKey: pair.privateKey,
    });
    await expect(badPublic.manager.onModuleInit()).rejects.toThrow('invalid VAPID public key');
    const badPrivate = buildManager(layout, {
      publicKey: pair.publicKey,
      privateKey: 'short',
    });
    await expect(badPrivate.manager.onModuleInit()).rejects.toThrow('invalid VAPID private key');
    expect(badPublic.log.lines.join('\n')).not.toContain(pair.privateKey);
  });

  test('rejects off-curve and mismatched env key pairs without logging key material', async () => {
    const layout = tempLayout();
    const pair = await generateVapidKeys();
    const other = await generateVapidKeys();
    const offCurvePublic = Buffer.alloc(65, 4).toString('base64url');
    const offCurve = buildManager(layout, {
      publicKey: offCurvePublic,
      privateKey: pair.privateKey,
    });
    await expect(offCurve.manager.onModuleInit()).rejects.toThrow('point is not a valid P-256');
    const mismatched = buildManager(layout, {
      publicKey: pair.publicKey,
      privateKey: other.privateKey,
    });
    await expectBootRejects(mismatched.manager);
    expect(mismatched.log.lines.join('\n')).not.toContain(other.privateKey);
  });

  test('rejects http, localhost and empty mailto subjects for explicit subject and PUBLIC_URL', async () => {
    const layout = tempLayout();
    for (const subject of [
      'http://push.example.com',
      'https://localhost',
      'https://127.0.0.1',
      'https://[::1]',
      'mailto:',
      'ftp://push.example.com',
    ]) {
      await expectBootRejects(buildManager(layout, { subject }).manager);
    }
    await expectBootRejects(buildManager(layout, { publicUrl: 'http://localhost:47474' }).manager);
  });

  test('rejects an existing key file with an off-curve or mismatched pair', async () => {
    const layout = tempLayout();
    const pair = await generateVapidKeys();
    const other = await generateVapidKeys();
    const path = join(layout.root, PUSH_VAPID_FILE);
    writeKeyFile(path, pair.publicKey, other.privateKey);
    await expectBootRejects(buildManager(layout).manager);
    writeKeyFile(path, Buffer.alloc(65, 4).toString('base64url'), pair.privateKey);
    await expectBootRejects(buildManager(layout).manager);
  });

  test('generates a P-256 VAPID pair once, writes it 0600, corrects mode, and reloads it', async () => {
    const layout = tempLayout();
    const { manager, log } = buildManager(layout);
    await manager.onModuleInit();
    const first = manager.resolvedKeys();
    expect(isValidVapidPublicKey(first.publicKey)).toBe(true);
    expect(isValidVapidPrivateKey(first.privateKey)).toBe(true);
    expect(first.subject).toBe(PUSH_VAPID_DEFAULT_SUBJECT);
    const path = join(layout.root, PUSH_VAPID_FILE);
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(log.lines.join('\n')).toContain('push VAPID subject is not configured');
    expect(log.lines.join('\n')).not.toContain(first.privateKey);
    chmodSync(path, 0o644);
    const second = buildManager(layout);
    await second.manager.onModuleInit();
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(second.manager.resolvedKeys()).toEqual(first);
    expect(second.log.lines.join('\n')).not.toContain(first.privateKey);
  });

  test('env keys override the stored file and subject resolves env, PUBLIC_URL, fallback', async () => {
    const layout = tempLayout();
    const stored = buildManager(layout, { subject: 'mailto:stored@example.com' });
    await stored.manager.onModuleInit();
    const fileKeys = stored.manager.resolvedKeys();
    const override = await generateVapidKeys();
    const env = buildManager(layout, {
      subject: '  mailto:ops@example.com  ',
      publicKey: override.publicKey,
      privateKey: override.privateKey,
    });
    await env.manager.onModuleInit();
    expect(env.manager.resolvedKeys()).toEqual({
      subject: 'mailto:ops@example.com',
      publicKey: override.publicKey,
      privateKey: override.privateKey,
    });
    const fromFile = buildManager(layout, { publicUrl: '  https://push.example.com/  ' });
    await fromFile.manager.onModuleInit();
    expect(fromFile.manager.resolvedKeys().subject).toBe('https://push.example.com/');
    expect(fromFile.manager.resolvedKeys().publicKey).toBe(fileKeys.publicKey);
    expect(env.log.lines.join('\n')).not.toContain(override.privateKey);
    expect(fromFile.log.lines.join('\n')).not.toContain(fileKeys.privateKey);
  });
});
