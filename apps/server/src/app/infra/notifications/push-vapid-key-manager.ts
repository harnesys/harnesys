import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { Configuration, Inject, Injectable, Logger, type ModuleInitHook } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  decodeBase64Url,
  isValidVapidPrivateKey,
  isValidVapidPublicKey,
  VAPID_PRIVATE_KEY_BYTES,
  VAPID_PUBLIC_KEY_BYTES,
} from '../../domain/notifications/push-keys.ts';
import { PushVapidConfigurationException } from '../../domain/notifications/push-vapid.error.ts';

export const PUSH_VAPID_FILE = 'push-vapid.json';
export const PUSH_VAPID_DEFAULT_SUBJECT = 'mailto:admin@localhost';
const FILE_MODE = 0o600;
const VAPID_PAIR_CHECK_BYTES = new TextEncoder().encode('harnesys-vapid-key-pair-check');
const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1']);

export interface PushVapidKeys {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export interface VapidKeyFile {
  publicKey: string;
  privateKey: string;
}

@Injectable()
export class PushVapidKeyManager implements ModuleInitHook {
  private readonly log: Logger;
  private resolved: PushVapidKeys | null = null;
  private loading: Promise<PushVapidKeys> | null = null;

  constructor(
    @Configuration() private readonly config: AppConfig,
    private readonly layout: HostFsLayoutPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.log = logger.child('push-vapid');
  }

  async onModuleInit(): Promise<void> {
    await this.resolve();
  }

  resolve(): Promise<PushVapidKeys> {
    if (this.resolved !== null) {
      return Promise.resolve(this.resolved);
    }
    if (this.loading === null) {
      this.loading = this.load().then((keys) => {
        this.resolved = keys;
        return keys;
      });
    }
    return this.loading;
  }

  resolvedKeys(): PushVapidKeys {
    if (this.resolved === null) {
      throw new PushVapidConfigurationException(
        'push VAPID keys are not initialized yet; wait for module initialization',
      );
    }
    return this.resolved;
  }

  private async load(): Promise<PushVapidKeys> {
    const push = this.config.harnesys.push;
    const subject = this.resolveSubject(push?.subject ?? '');
    const envPublicKey = (push?.publicKey ?? '').trim();
    const envPrivateKey = (push?.privateKey ?? '').trim();
    if (envPublicKey !== '' || envPrivateKey !== '') {
      if (envPublicKey === '' || envPrivateKey === '') {
        throw new PushVapidConfigurationException(
          'HARNESYS_VAPID_PUBLIC_KEY and HARNESYS_VAPID_PRIVATE_KEY must be set together',
        );
      }
      await assertValidVapidKeyPair(envPublicKey, envPrivateKey, 'environment');
      this.log.info({ source: 'env' }, 'push VAPID keys loaded');
      return { subject, publicKey: envPublicKey, privateKey: envPrivateKey };
    }
    const path = join(this.layout.home(), PUSH_VAPID_FILE);
    let fileKeys = await readExistingKeyFile(path);
    if (fileKeys === null) {
      const generated = await generateVapidKeys();
      this.layout.ensureHome();
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const created = createKeyFileExclusive(path, generated);
      fileKeys = created ? generated : await readRequiredKeyFile(path);
      this.log.info({ source: created ? 'generated' : 'file' }, 'push VAPID keys ready');
    } else {
      this.log.info({ source: 'file' }, 'push VAPID keys loaded');
    }
    return { subject, publicKey: fileKeys.publicKey, privateKey: fileKeys.privateKey };
  }

  private resolveSubject(configuredSubject: string): string {
    const subject = configuredSubject.trim();
    if (subject !== '') {
      return validateVapidSubject(subject, 'HARNESYS_VAPID_SUBJECT');
    }
    const publicUrl = this.config.harnesys.publicUrl.trim();
    if (publicUrl !== '') {
      return validateVapidSubject(publicUrl, 'PUBLIC_URL');
    }
    this.log.warn(
      { fallback: PUSH_VAPID_DEFAULT_SUBJECT },
      'push VAPID subject is not configured; set HARNESYS_VAPID_SUBJECT or PUBLIC_URL',
    );
    return PUSH_VAPID_DEFAULT_SUBJECT;
  }
}

export function validateVapidSubject(value: string, source: string): string {
  const subject = value.trim();
  if (subject.toLowerCase().startsWith('mailto:')) {
    const address = (subject.slice('mailto:'.length).split('?')[0] ?? '').trim();
    if (address === '') {
      throw new PushVapidConfigurationException(
        `invalid VAPID subject from ${source}; mailto: requires a non-empty address`,
      );
    }
    return subject;
  }
  let url: URL;
  try {
    url = new URL(subject);
  } catch {
    throw new PushVapidConfigurationException(
      `invalid VAPID subject from ${source}; expected a mailto: address or an https:// URL`,
    );
  }
  if (url.protocol !== 'https:') {
    throw new PushVapidConfigurationException(
      `invalid VAPID subject from ${source}; expected a mailto: address or an https:// URL, got ${url.protocol}`,
    );
  }
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (host === '' || LOCAL_HOSTS.has(host)) {
    throw new PushVapidConfigurationException(
      `invalid VAPID subject from ${source}; https URL must not use localhost or loopback host ${url.hostname}`,
    );
  }
  return subject;
}

export async function assertValidVapidKeyPair(
  publicKey: string,
  privateKey: string,
  source: string,
): Promise<void> {
  if (!isValidVapidPublicKey(publicKey)) {
    throw new PushVapidConfigurationException(
      `invalid VAPID public key from ${source}; expected a base64url ${VAPID_PUBLIC_KEY_BYTES}-byte uncompressed P-256 point starting with 0x04`,
    );
  }
  if (!isValidVapidPrivateKey(privateKey)) {
    throw new PushVapidConfigurationException(
      `invalid VAPID private key from ${source}; expected a base64url ${VAPID_PRIVATE_KEY_BYTES}-byte scalar`,
    );
  }
  const publicBytes = decodeBase64Url(publicKey);
  const privateBytes = decodeBase64Url(privateKey);
  if (publicBytes === null || privateBytes === null) {
    throw new PushVapidConfigurationException(`invalid VAPID key pair from ${source}`);
  }
  let verificationKey: CryptoKey;
  try {
    verificationKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(publicBytes),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
  } catch {
    throw new PushVapidConfigurationException(
      `invalid VAPID public key from ${source}; point is not a valid P-256 curve point`,
    );
  }
  let signingKey: CryptoKey;
  try {
    signingKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: Buffer.from(publicBytes.slice(1, 33)).toString('base64url'),
        y: Buffer.from(publicBytes.slice(33, 65)).toString('base64url'),
        d: Buffer.from(privateBytes).toString('base64url'),
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign'],
    );
  } catch {
    throw new PushVapidConfigurationException(
      `invalid VAPID key pair from ${source}; private key does not match the public key or is not a valid P-256 scalar`,
    );
  }
  let verified: boolean;
  try {
    const signature = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      VAPID_PAIR_CHECK_BYTES,
    );
    verified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verificationKey,
      signature,
      VAPID_PAIR_CHECK_BYTES,
    );
  } catch {
    throw new PushVapidConfigurationException(
      `invalid VAPID key pair from ${source}; key pair failed P-256 sign/verify check`,
    );
  }
  if (!verified) {
    throw new PushVapidConfigurationException(
      `invalid VAPID key pair from ${source}; public and private keys do not match`,
    );
  }
}

export async function generateVapidKeys(): Promise<VapidKeyFile> {
  const keyPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
  if (publicBytes.length !== VAPID_PUBLIC_KEY_BYTES || publicBytes[0] !== 0x04) {
    throw new PushVapidConfigurationException(
      `generated VAPID public key has invalid length ${publicBytes.length}`,
    );
  }
  const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const privateKey = privateJwk.d ?? '';
  const publicKey = Buffer.from(publicBytes).toString('base64url');
  await assertValidVapidKeyPair(publicKey, privateKey, 'generated key pair');
  return { publicKey, privateKey };
}

async function readExistingKeyFile(path: string): Promise<VapidKeyFile | null> {
  if (!existsSync(path)) {
    return null;
  }
  return await readRequiredKeyFile(path);
}

async function readRequiredKeyFile(path: string): Promise<VapidKeyFile> {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    throw new PushVapidConfigurationException(
      `unable to read push VAPID key file: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new PushVapidConfigurationException(
      `push VAPID key file ${path} is not valid JSON; fix or remove it`,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new PushVapidConfigurationException(
      `push VAPID key file ${path} must contain publicKey and privateKey`,
    );
  }
  const record = parsed as Record<string, unknown>;
  const publicKey = typeof record.publicKey === 'string' ? record.publicKey.trim() : '';
  const privateKey = typeof record.privateKey === 'string' ? record.privateKey.trim() : '';
  await assertValidVapidKeyPair(publicKey, privateKey, `file ${path}`);
  ensureKeyFileMode(path);
  return { publicKey, privateKey };
}

function ensureKeyFileMode(path: string): void {
  try {
    chmodSync(path, FILE_MODE);
  } catch (error) {
    throw new PushVapidConfigurationException(
      `unable to secure push VAPID key file ${path} with mode 0600: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function createKeyFileExclusive(path: string, keys: VapidKeyFile): boolean {
  const tmpPath = join(dirname(path), `.${PUSH_VAPID_FILE}.${randomUUID()}.tmp`);
  writeFileSync(tmpPath, `${JSON.stringify(keys, null, 2)}\n`, {
    mode: FILE_MODE,
    flag: 'wx',
  });
  chmodSync(tmpPath, FILE_MODE);
  try {
    linkSync(tmpPath, path);
    chmodSync(path, FILE_MODE);
    removeTempFile(tmpPath);
    return true;
  } catch (error) {
    removeTempFile(tmpPath);
    if (isEexist(error)) {
      return false;
    }
    throw error;
  }
}

function removeTempFile(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    return;
  }
}

function isEexist(error: unknown): boolean {
  return isErrno(error, 'EEXIST');
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}
