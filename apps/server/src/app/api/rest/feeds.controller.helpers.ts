import { FEED_ATTACHMENT_MAX_BYTES, type Feed } from '@harnesys/contracts';
import type { ActorDirectory } from '../../application/actors/actor-directory.ts';
import { resolveFeedUserActor } from '../../application/feeds/feed-access.ts';
import type { SetFeedArchiveUseCase } from '../../application/feeds/set-feed-archive.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { contentDisposition } from './content-disposition.ts';

export const FEED_ATTACHMENT_UPLOAD_BODY_LIMIT_BYTES = FEED_ATTACHMENT_MAX_BYTES + 1024 * 1024;

export function feedAttachmentResponse(content: {
  bytes: Uint8Array;
  mediaType?: string | null;
  name: string;
  meta: { kind: string };
}): Response {
  return new Response(new Uint8Array(content.bytes), {
    headers: {
      'Content-Type': content.mediaType || 'application/octet-stream',
      'Content-Disposition': contentDisposition(
        content.meta.kind === 'image' ? 'inline' : 'attachment',
        content.name,
      ),
    },
  });
}

export function canWrite(principal: UserPrincipal): boolean {
  return principal.capabilities.includes('desk.write');
}

export function canManageShared(principal: UserPrincipal): boolean {
  return principal.capabilities.includes('org.update');
}

export async function setFeedArchive(input: {
  useCase: SetFeedArchiveUseCase;
  actors: ActorDirectory;
  orgId: string;
  feedId: string;
  principal: UserPrincipal;
  archived: boolean;
}): Promise<Feed> {
  const actor = await resolveFeedUserActor(input.actors, input.orgId, input.principal.userId);
  return await input.useCase.execute({
    orgId: input.orgId,
    feedId: input.feedId,
    actorId: actor.actorId,
    canWrite: canWrite(input.principal),
    canManageShared: canManageShared(input.principal),
    archived: input.archived,
  });
}
