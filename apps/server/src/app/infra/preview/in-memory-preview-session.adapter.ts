import { Injectable } from '@harnesys/brix';
import {
  isPreviewSessionExpired,
  type PreviewSession,
} from '../../domain/preview/preview-session.ts';
import type { PreviewSessionDedupeKey } from '../../domain/preview/preview-session-registry.port.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';

@Injectable()
export class InMemoryPreviewSessionAdapter extends PreviewSessionRegistryPort {
  private readonly byToken = new Map<string, PreviewSession>();
  private readonly byOrg = new Map<string, Map<string, PreviewSession>>();

  findByToken(token: string): PreviewSession | null {
    const session = this.byToken.get(token);
    if (!session) {
      return null;
    }
    if (isPreviewSessionExpired(session)) {
      this.remove(session);
      return null;
    }
    return session;
  }

  findActiveByDedupe(key: PreviewSessionDedupeKey): PreviewSession | null {
    const orgSessions = this.byOrg.get(key.orgId);
    if (!orgSessions) {
      return null;
    }
    for (const session of [...orgSessions.values()]) {
      if (isPreviewSessionExpired(session)) {
        this.remove(session);
        continue;
      }
      if (matchesDedupe(session, key)) {
        return session;
      }
    }
    return null;
  }

  listByOrg(orgId: string): PreviewSession[] {
    const orgSessions = this.byOrg.get(orgId);
    if (!orgSessions) {
      return [];
    }
    const active: PreviewSession[] = [];
    for (const session of [...orgSessions.values()]) {
      if (isPreviewSessionExpired(session)) {
        this.remove(session);
        continue;
      }
      active.push(session);
    }
    return active;
  }

  save(session: PreviewSession): void {
    this.byToken.set(session.id, session);
    let orgSessions = this.byOrg.get(session.orgId);
    if (!orgSessions) {
      orgSessions = new Map();
      this.byOrg.set(session.orgId, orgSessions);
    }
    orgSessions.set(session.id, session);
  }

  delete(orgId: string, id: string): boolean {
    const orgSessions = this.byOrg.get(orgId);
    const session = orgSessions?.get(id);
    if (!orgSessions || !session) {
      return false;
    }
    if (isPreviewSessionExpired(session)) {
      this.remove(session);
      return false;
    }
    orgSessions.delete(id);
    this.byToken.delete(id);
    if (orgSessions.size === 0) {
      this.byOrg.delete(orgId);
    }
    return true;
  }

  private remove(session: PreviewSession): void {
    this.byToken.delete(session.id);
    const orgSessions = this.byOrg.get(session.orgId);
    if (!orgSessions) {
      return;
    }
    orgSessions.delete(session.id);
    if (orgSessions.size === 0) {
      this.byOrg.delete(session.orgId);
    }
  }
}

function matchesDedupe(session: PreviewSession, key: PreviewSessionDedupeKey): boolean {
  if (key.kind === 'static') {
    return (
      session.kind === 'static' &&
      session.sourceId === key.sourceId &&
      session.worktreeId === key.worktreeId &&
      session.path === key.path
    );
  }
  if (key.kind === 'proxy') {
    return session.kind === 'proxy' && session.port === key.port;
  }
  return (
    session.kind === 'external' &&
    session.externalOrigin !== null &&
    `${session.externalOrigin}${session.path ?? '/'}` === key.externalUrl
  );
}
