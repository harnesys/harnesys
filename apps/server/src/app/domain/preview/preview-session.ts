import type { PreviewSessionKind } from '@harnesys/contracts';

export const PREVIEW_SESSION_TTL_MS = 4 * 60 * 60 * 1000;

export interface PreviewSession {
  id: string;
  orgId: string;
  kind: PreviewSessionKind;
  name: string;
  sourceId: string | null;
  path: string | null;
  worktreeId: string | null;
  port: number | null;
  rootPath: string | null;
  externalOrigin: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface CreatePreviewSessionInput {
  orgId: string;
  kind: PreviewSessionKind;
  name: string;
  sourceId: string | null;
  path: string | null;
  worktreeId: string | null;
  port: number | null;
  rootPath: string | null;
  externalOrigin: string | null;
  nowMs?: number;
}

export function createPreviewSession(input: CreatePreviewSessionInput): PreviewSession {
  const nowMs = input.nowMs ?? Date.now();
  return {
    id: createPreviewToken(),
    orgId: input.orgId,
    kind: input.kind,
    name: input.name,
    sourceId: input.sourceId,
    path: input.path,
    worktreeId: input.worktreeId,
    port: input.port,
    rootPath: input.rootPath,
    externalOrigin: input.externalOrigin,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + PREVIEW_SESSION_TTL_MS).toISOString(),
  };
}

export function createPreviewToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isPreviewSessionExpired(session: PreviewSession, nowMs = Date.now()): boolean {
  const expiresMs = Date.parse(session.expiresAt);
  return Number.isNaN(expiresMs) || expiresMs <= nowMs;
}
