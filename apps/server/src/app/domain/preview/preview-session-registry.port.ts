import type { PreviewSession } from './preview-session.ts';

export type PreviewSessionDedupeKey =
  | {
      kind: 'static';
      orgId: string;
      sourceId: string;
      worktreeId: string | null;
      path: string;
    }
  | {
      kind: 'proxy';
      orgId: string;
      port: number;
    };

export abstract class PreviewSessionRegistryPort {
  abstract findByToken(token: string): PreviewSession | null;
  abstract findActiveByDedupe(key: PreviewSessionDedupeKey): PreviewSession | null;
  abstract listByOrg(orgId: string): PreviewSession[];
  abstract save(session: PreviewSession): void;
  abstract delete(orgId: string, id: string): boolean;
}
