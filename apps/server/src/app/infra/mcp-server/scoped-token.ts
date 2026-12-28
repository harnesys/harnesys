import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';

export const MCP_TOKEN_PREFIX = 'hmt_';
export const MCP_TOKEN_FILE_NAME = 'mcp-tokens.json';
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

export interface McpTokenScopes {
  allowTools?: string[];
  denyTools?: string[];
}

export interface McpTokenRecord {
  id: string;
  orgId: string;
  agentId: string;
  threadId?: string;
  label: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  scopes: McpTokenScopes;
}

export interface McpTokenPrincipal {
  tokenId: string;
  orgId: string;
  agentId: string;
  threadId?: string;
  label: string | null;
  scopes: McpTokenScopes;
}

interface StoredMcpTokenRecord extends McpTokenRecord {
  hash: string;
}

interface TokenFile {
  version: 1;
  tokens: StoredMcpTokenRecord[];
}

export interface IssueMcpTokenInput {
  orgId: string;
  agentId: string;
  threadId?: string | null;
  label?: string | null;
  expiresAt?: string | null;
  scopes?: McpTokenScopes;
}

export interface IssuedMcpToken {
  token: string;
  record: McpTokenRecord;
}

export function hashMcpToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function safeHashEquals(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const cleaned = [
    ...new Set(
      value
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0),
    ),
  ];
  return cleaned;
}

export function normalizeTokenScopes(input?: McpTokenScopes): McpTokenScopes {
  const allowTools = stringList(input?.allowTools);
  const denyTools = stringList(input?.denyTools);
  return {
    ...(allowTools !== undefined && allowTools.length > 0 ? { allowTools } : {}),
    ...(denyTools !== undefined && denyTools.length > 0 ? { denyTools } : {}),
  };
}

function copyScopes(scopes: McpTokenScopes): McpTokenScopes {
  return {
    ...(scopes.allowTools !== undefined ? { allowTools: [...scopes.allowTools] } : {}),
    ...(scopes.denyTools !== undefined ? { denyTools: [...scopes.denyTools] } : {}),
  };
}

function toPublicRecord(record: StoredMcpTokenRecord): McpTokenRecord {
  return {
    id: record.id,
    orgId: record.orgId,
    agentId: record.agentId,
    ...(record.threadId === undefined ? {} : { threadId: record.threadId }),
    label: record.label,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt,
    scopes: copyScopes(record.scopes),
  };
}

function parseScopes(raw: unknown): McpTokenScopes {
  if (!isRecord(raw)) {
    return {};
  }
  return normalizeTokenScopes({
    ...(stringList(raw.allowTools) === undefined ? {} : { allowTools: stringList(raw.allowTools) }),
    ...(stringList(raw.denyTools) === undefined ? {} : { denyTools: stringList(raw.denyTools) }),
  });
}

function parseStoredRecord(entry: unknown): StoredMcpTokenRecord {
  if (
    !isRecord(entry) ||
    typeof entry.id !== 'string' ||
    typeof entry.hash !== 'string' ||
    typeof entry.orgId !== 'string' ||
    typeof entry.agentId !== 'string'
  ) {
    throw new Error('MCP token store is malformed');
  }
  return {
    id: entry.id,
    hash: entry.hash,
    orgId: entry.orgId,
    agentId: entry.agentId,
    ...(typeof entry.threadId === 'string' && entry.threadId.length > 0
      ? { threadId: entry.threadId }
      : {}),
    label: typeof entry.label === 'string' ? entry.label : null,
    createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
    expiresAt: typeof entry.expiresAt === 'string' ? entry.expiresAt : null,
    revokedAt: typeof entry.revokedAt === 'string' ? entry.revokedAt : null,
    scopes: parseScopes(entry.scopes),
  };
}

function parseTokenFile(raw: string): TokenFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('MCP token store is malformed');
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.tokens)) {
    throw new Error('MCP token store is malformed');
  }
  return { version: 1, tokens: parsed.tokens.map(parseStoredRecord) };
}

function trimOrNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function validateExpiry(expiresAt: string | null): string | null {
  if (expiresAt === null) {
    return null;
  }
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) {
    throw new Error('expiresAt must be an ISO 8601 timestamp');
  }
  if (parsed <= Date.now()) {
    throw new Error('expiresAt must be in the future');
  }
  return new Date(parsed).toISOString();
}

function isExpired(expiresAt: string | null, nowMs: number): boolean {
  if (expiresAt === null) {
    return false;
  }
  const parsed = Date.parse(expiresAt);
  return Number.isNaN(parsed) || parsed <= nowMs;
}

@Injectable()
export class ScopedTokenStore {
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(private readonly layout: HostFsLayoutPort) {}

  private pathOf(orgId: string): string {
    return join(this.layout.orgDir(orgId), MCP_TOKEN_FILE_NAME);
  }

  private read(orgId: string): StoredMcpTokenRecord[] {
    const path = this.pathOf(orgId);
    if (!existsSync(path)) {
      return [];
    }
    return parseTokenFile(readFileSync(path, 'utf8')).tokens;
  }

  private write(orgId: string, tokens: StoredMcpTokenRecord[]): void {
    this.layout.ensureOrgDir(orgId);
    const path = this.pathOf(orgId);
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    const file: TokenFile = { version: 1, tokens };
    const tmpPath = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(file, null, 2), { mode: FILE_MODE });
    chmodSync(tmpPath, FILE_MODE);
    renameSync(tmpPath, path);
  }

  private withLock<T>(orgId: string, fn: () => T | Promise<T>): Promise<T> {
    const previous = this.locks.get(orgId) ?? Promise.resolve();
    const next = previous.then(fn, fn);
    this.locks.set(
      orgId,
      next.catch(() => undefined),
    );
    return next;
  }

  async issue(input: IssueMcpTokenInput): Promise<IssuedMcpToken> {
    const orgId = input.orgId.trim();
    const agentId = input.agentId.trim();
    if (orgId.length === 0) {
      throw new Error('orgId is required');
    }
    if (agentId.length === 0) {
      throw new Error('agentId is required');
    }
    const threadId = trimOrNull(input.threadId);
    const label = trimOrNull(input.label);
    const expiresAt = validateExpiry(input.expiresAt ?? null);
    const token = `${MCP_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
    const record: StoredMcpTokenRecord = {
      id: randomUUID(),
      hash: hashMcpToken(token),
      orgId,
      agentId,
      ...(threadId === null ? {} : { threadId }),
      label,
      createdAt: new Date().toISOString(),
      expiresAt,
      revokedAt: null,
      scopes: normalizeTokenScopes(input.scopes),
    };
    await this.withLock(orgId, () => {
      const tokens = this.read(orgId);
      tokens.push(record);
      this.write(orgId, tokens);
    });
    return { token, record: toPublicRecord(record) };
  }

  async list(orgId: string): Promise<McpTokenRecord[]> {
    return this.read(orgId)
      .filter((record) => record.orgId === orgId)
      .map(toPublicRecord);
  }

  async revoke(orgId: string, tokenId: string): Promise<boolean> {
    return this.withLock(orgId, () => {
      const tokens = this.read(orgId);
      const record = tokens.find((entry) => entry.id === tokenId && entry.orgId === orgId);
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

  async verify(orgId: string, token: string): Promise<McpTokenPrincipal | null> {
    if (!token.startsWith(MCP_TOKEN_PREFIX) || token.length <= MCP_TOKEN_PREFIX.length) {
      return null;
    }
    const tokenHash = hashMcpToken(token);
    let tokens: StoredMcpTokenRecord[];
    try {
      tokens = this.read(orgId);
    } catch {
      return null;
    }
    let matched: StoredMcpTokenRecord | undefined;
    for (const entry of tokens) {
      if (safeHashEquals(entry.orgId === orgId ? entry.hash : '', tokenHash)) {
        matched = entry;
      }
    }
    if (matched === undefined || matched.orgId !== orgId) {
      return null;
    }
    if (matched.revokedAt !== null || isExpired(matched.expiresAt, Date.now())) {
      return null;
    }
    return {
      tokenId: matched.id,
      orgId: matched.orgId,
      agentId: matched.agentId,
      ...(matched.threadId === undefined ? {} : { threadId: matched.threadId }),
      label: matched.label,
      scopes: copyScopes(matched.scopes),
    };
  }
}
