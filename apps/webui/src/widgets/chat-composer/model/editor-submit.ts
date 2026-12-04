import type { ComposerPayload } from './composer-doc';
import { clearComposerDraft } from './composer-drafts';
import type { ComposerMode } from './composer-mode';
import { executeComposerSlash, submitComposer } from './composer-submit';
import { getPendingFile } from './pending-files';
import type { SlashCommand } from './slash-commands';
import type { ComposerReplyOptions } from './use-reply-quote';

interface EditorSubmitSurface {
  getPayload(): ComposerPayload;
  clear(): void;
}

export function submitEditorComposer({
  editor,
  threadId,
  isGroupThread,
  currentEffort,
  mode,
  disabled,
  setSending,
  replyOptions,
}: {
  editor: EditorSubmitSurface | null;
  threadId: string;
  isGroupThread: boolean;
  currentEffort: string | undefined;
  mode: ComposerMode;
  disabled: boolean;
  setSending: (value: boolean) => void;
  replyOptions: ComposerReplyOptions;
}): void {
  const payload = editor?.getPayload() ?? {
    text: '',
    skills: [],
    attachments: [],
    mentionedActorIds: [],
  };
  const files = payload.attachments.flatMap((token) => {
    const file = getPendingFile(token);
    return file ? [file] : [];
  });
  submitComposer({
    payload,
    files,
    threadId,
    effort: isGroupThread ? undefined : currentEffort,
    mode,
    disabled,
    setSending,
    clear: () => {
      clearComposerDraft(threadId);
      editor?.clear();
    },
    ...replyOptions,
  });
}

export function runEditorSlashCommand({
  command,
  threadId,
  disabled,
  setSending,
}: {
  command: SlashCommand;
  threadId: string;
  disabled: boolean;
  setSending: (value: boolean) => void;
}): void {
  void executeComposerSlash(command, { threadId, disabled, setSending });
}
