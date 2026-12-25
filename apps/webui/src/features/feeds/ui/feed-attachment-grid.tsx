import type { FeedAttachment } from '@harnesys/contracts';
import { openFile } from '@/features/ide';
import type { FeedAttachmentFileRef } from '@/features/open-file';
import { useAuthedBlobUrl } from '@/shared/api/blob-url';
import { loadFeedAttachment } from '@/shared/api/feeds';
import { isTextLike } from '@/shared/lib/file-meta';
import { AttachmentTile, useBlobTextPreview } from '@/shared/ui/attachment-tile';

export function FeedAttachmentGrid({
  orgId,
  entryId,
  attachments,
  captions,
}: {
  orgId: string;
  entryId: string;
  attachments: readonly FeedAttachment[];
  captions?: Readonly<Record<string, string>>;
}) {
  if (attachments.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-2.5" data-testid="feed-attachments">
      {attachments.map((attachment) => (
        <FeedAttachmentItem
          key={attachment.id}
          orgId={orgId}
          entryId={entryId}
          attachment={attachment}
          caption={captions?.[attachment.id]}
        />
      ))}
    </div>
  );
}

function FeedAttachmentItem({
  orgId,
  entryId,
  attachment,
  caption,
}: {
  orgId: string;
  entryId: string;
  attachment: FeedAttachment;
  caption?: string;
}) {
  const isImage = attachment.kind === 'image';
  const textLike = !isImage && isTextLike(attachment.name, attachment.mediaType);
  const load = (signal: AbortSignal) => loadFeedAttachment(orgId, entryId, attachment.id, signal);
  const { url, error } = useAuthedBlobUrl(
    isImage || textLike ? load : null,
    `${orgId}:${entryId}:${attachment.id}`,
  );
  const preview = useBlobTextPreview(textLike ? url : null);
  const target: FeedAttachmentFileRef = {
    source: 'feed-attachment',
    orgId,
    entryId,
    attachmentId: attachment.id,
    name: attachment.name,
    mediaType: attachment.mediaType,
  };
  return (
    <div className="flex max-w-40 flex-col gap-1">
      <AttachmentTile
        name={attachment.name}
        mediaType={attachment.mediaType}
        bytes={attachment.sizeBytes}
        thumb={isImage ? url : null}
        preview={textLike ? preview : null}
        href={url ?? undefined}
        load={load}
        onOpen={() => openFile(target)}
        failed={isImage && Boolean(error)}
      />
      {caption ? (
        <span className="line-clamp-2 px-0.5 text-[11px] text-muted-foreground leading-snug">
          {caption}
        </span>
      ) : null}
    </div>
  );
}
