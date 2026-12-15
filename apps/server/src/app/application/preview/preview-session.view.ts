import { basename } from 'node:path';
import type { PreviewSessionView } from '@harnesys/contracts';
import type { PreviewSession } from '../../domain/preview/preview-session.ts';
import type {
  PreviewRequestOrigin,
  PreviewUrlPort,
} from '../../domain/preview/preview-url.port.ts';

export function previewOriginOf(
  session: PreviewSession,
  urlPort: PreviewUrlPort,
  request: PreviewRequestOrigin,
): string {
  return urlPort.buildOrigin({ token: session.id, request });
}

export function toPreviewSessionView(
  session: PreviewSession,
  urlPort: PreviewUrlPort,
  request: PreviewRequestOrigin,
): PreviewSessionView {
  const origin = previewOriginOf(session, urlPort, request);
  const url =
    session.kind === 'static' ? `${origin}/${encodeEntrySegment(session.path)}` : `${origin}/`;
  return {
    id: session.id,
    kind: session.kind,
    name: session.name,
    url,
    sourceId: session.sourceId,
    path: session.path,
    worktreeId: session.worktreeId,
    port: session.port,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
  };
}

function encodeEntrySegment(path: string | null): string {
  if (!path) {
    return '';
  }
  const entry = basename(path);
  if (entry === '' || entry === '.') {
    return '';
  }
  return encodeURIComponent(entry);
}
