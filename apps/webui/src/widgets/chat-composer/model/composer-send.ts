import type { MessageQuote } from '@harnesys/contracts';
import type { ThreadAttachment } from '@harnesys/studio-shared';
import { sendMessage } from '@/features/send-message';
import { uploadThreadAttachment } from '@/shared/api';
import {
  resolveAttachmentPlaceholders,
  threadAttachmentMarkdownLink,
} from '@/shared/lib/thread-attachment-link';
import type { ComposerMode } from './composer-mode';
export interface UploadAndSendItem {
  token: string;
  file: File;
}
export interface UploadAndSendOptions {
  threadId: string;
  content: string;
  quote?: MessageQuote;
  files: UploadAndSendItem[];
  mode: ComposerMode;
  skills: string[];
  mentionedActorIds: string[];
  onFailure?: () => void;
}
export async function uploadAndSend(options: UploadAndSendOptions): Promise<void> {
  const { threadId, content, quote, files, mode, skills, mentionedActorIds, onFailure } = options;
  const uploaded: ThreadAttachment[] = [];
  const uploadedByToken = new Map<string, ThreadAttachment>();
  for (const item of files) {
    const attachment = await uploadThreadAttachment(threadId, item.file);
    uploaded.push(attachment);
    uploadedByToken.set(item.token, attachment);
  }
  const resolvedContent = resolveAttachmentPlaceholders(content, (token, label) => {
    const attachment = uploadedByToken.get(token);
    return attachment
      ? threadAttachmentMarkdownLink(attachment.name || label, threadId, attachment.id)
      : null;
  });
  await sendMessage({
    threadId,
    content: resolvedContent,
    quote,
    attachments: uploaded,
    mode,
    skills,
    mentionedActorIds,
    onFailure,
  });
}
export function filesFromClipboard(data: DataTransfer): File[] {
  const fromFiles = Array.from(data.files);
  if (fromFiles.length > 0) {
    return fromFiles;
  }
  return Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .flatMap((item) => {
      const file = item.getAsFile();
      return file ? [file] : [];
    });
}
