import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';

const TOKEN_PREFIX = 'hsa2a_';
const TOKEN_FILE_NAME = 'tokens.json';
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

export const A2A_TOKEN_CAPABILITIES = ['desk.read', 'desk.write'] as const;
export type A2ATokenCapability = (typeof A2A_TOKEN_CAPABILITIES)[number];

export interface A2ATokenRecord {
  id: string;
  orgId: string;
  agentId: string;
  subjectUserId: string;
  label: string | null;
  capabilities: string[];
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

interface StoredA2ATokenRecord extends A2ATokenRecord {
  tokenHash: string;
}

interface TokenFile {
  version: 1;
  tokens: StoredA2ATokenRecord[];
}

export interface IssueA2ATokenInput {
  orgId: string;
  agentId: string;
  subjectUserId: string;
  label?: string | null;
  capabilities?: readonly string[];
  expiresAt?: string | null;
}

export interface IssuedA2AToken {
  token: string;
  record: A2ATokenRecord;
}

export function hashA2AToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toPublicRecord(record: StoredA2ATokenRecord): A2ATokenRecord {
  return {
    id: record.id,
    orgId: record.orgId,
    agentId: record.agentId,
    subjectUserId: record.subjectUserId,
    label: record.label,
    capabilities: [...record.capabilities],
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTokenFile(raw: string): TokenFile {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.tokens)) {
    throw new Error('A2A token store is malformed');
  }
  const tokens: StoredA2ATokenRecord[] = [];
  for (const entry of parsed.tokens) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      typeof entry.tokenHash !== 'string' ||
      typeof entry.orgId !== 'string' ||
      typeof entry.agentId !== 'string' ||
      typeof entry.subjectUserId !== 'string' ||
      !Array.isArray(entry.capabilities) ||
      entry.capabilities.some((capability) => typeof capability !== 'string')
    ) {
      throw new Error('A2A token store is malformed');
    }
    tokens.push({
      id: entry.id,
      tokenHash: entry.tokenHash,
      orgId: entry.orgId,
      agentId: entry.agentId,
      subjectUserId: entry.subjectUserId,
      label: typeof entry.label === 'string' ? entry.label : null,
      capabilities: entry.capabilities as string[],
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
      expiresAt: typeof entry.expiresAt === 'string' ? entry.expiresAt : null,
      revokedAt: typeof entry.revokedAt === 'string' ? entry.revokedAt : null,
    });
  }
  return { version: 1, tokens };
}

@Injectable()
export class A2ATokenStore {
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(private readonly layout: HostFsLayoutPort) {}

  private pathOf(orgId: string): string {
    return join(this.layout.orgDataDir(orgId), 'a2a', TOKEN_FILE_NAME);
  }

  private read(orgId: string): StoredA2ATokenRecord[] {
    const path = this.pathOf(orgId);
    if (!existsSync(path)) {
      return [];
    }
    const raw = readFileSync(path, 'utf8');
    return parseTokenFile(raw).tokens;
  }

  private write(orgId: string, tokens: StoredA2ATokenRecord[]): void {
    this.layout.ensureOrgDataDir(orgId);
    const path = this.pathOf(orgId);
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    chmodSync(dir, DIR_MODE);
    const file: TokenFile = { version: 1, tokens };
    const tmpPath = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(file, null, 2), { mode: FILE_MODE });
    chmodSync(tmpPath, FILE_MODE);
    renameSync(tmpPath, path);
  }

  private withLock<T>(orgId: string, fn: () => T | Promise<T>): Promise<T> {
    const key = `${orgId}:${this.pathOf(orgId)}`;
    const previous = this.locks.get(key) ?? Promise.resolve();
    const next = previous.then(fn, fn);
    this.locks.set(
      key,
      next.catch(() => undefined),
    );
    return next;
  }

  async issue(input: IssueA2ATokenInput): Promise<IssuedA2AToken> {
    const label = input.label?.trim() ? input.label.trim() : null;
    const expiresAt = input.expiresAt ?? null;
    const now = new Date();
    if (expiresAt !== null && Number.isNaN(Date.parse(expiresAt))) {
      throw new Error('expiresAt must be an ISO 8601 timestamp');
    }
    if (expiresAt !== null && Date.parse(expiresAt) <= now.getTime()) {
      throw new Error('expiresAt must be in the future');
    }
    const capabilities = [
      ...new Set(
        (input.capabilities ?? A2A_TOKEN_CAPABILITIES).filter(
          (capability): capability is A2ATokenCapability =>
            (A2A_TOKEN_CAPABILITIES as readonly string[]).includes(capability),
        ),
      ),
    ];
    if (capabilities.length === 0) {
      throw new Error('at least one A2A token capability is required');
    }
    const token = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
    const record: StoredA2ATokenRecord = {
      id: randomUUID(),
      tokenHash: hashA2AToken(token),
      orgId: input.orgId,
      agentId: input.agentId,
      subjectUserId: input.subjectUserId,
      label,
      capabilities,
      createdAt: now.toISOString(),
      expiresAt,
      revokedAt: null,
    };
    await this.withLock(input.orgId, () => {
      const tokens = this.read(input.orgId);
      tokens.push(record);
      this.write(input.orgId, tokens);
    });
    return { token, record: toPublicRecord(record) };
  }

  async list(orgId: string, agentId: string): Promise<A2ATokenRecord[]> {
    return this.read(orgId)
      .filter((record) => record.orgId === orgId && record.agentId === agentId)
      .map(toPublicRecord);
  }

  async revoke(orgId: string, agentId: string, tokenId: string): Promise<boolean> {
    return this.withLock(orgId, () => {
      const tokens = this.read(orgId);
      const record = tokens.find(
        (entry) => entry.id === tokenId && entry.orgId === orgId && entry.agentId === agentId,
      );
      if (record === undefined) {
        return false;
      }
      if (record.revokedAt === null) {
        record.revokedAt = new Date().toISOString();
        this.write(orgId, tokens);
      }
      return true;
    });
  }

  async findActiveByToken(orgId: string, token: string): Promise<A2ATokenRecord | null> {
    if (!token.startsWith(TOKEN_PREFIX) || token.length <= TOKEN_PREFIX.length) {
      return null;
    }
    const tokenHash = hashA2AToken(token);
    let tokens: StoredA2ATokenRecord[];
    try {
      tokens = this.read(orgId);
    } catch {
      return null;
    }
    const now = Date.now();
    const record = tokens.find((entry) => entry.tokenHash === tokenHash);
    if (record === undefined) {
      return null;
    }
    if (record.revokedAt !== null) {
      return null;
    }
    if (record.expiresAt !== null) {
      const expiresMs = Date.parse(record.expiresAt);
      if (Number.isNaN(expiresMs) || expiresMs <= now) {
        return null;
      }
    }
    if (record.orgId !== orgId) {
      return null;
    }
    return toPublicRecord(record);
  }
}
