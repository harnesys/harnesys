import { DEFAULT_MODE_ID } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { Agent } from '@/entities/agent';
import { useAgentStore } from '@/entities/agent';
import { useSessionStore } from '@/entities/session';
import type { Thread } from '@/entities/thread';
import { useThreadWorktreeStore } from '@/entities/thread';
import { useThreadEvents } from '@/features/desk';
import { ThreadQueueStack } from '@/features/message-queue';
import { pendingHitl, useRunPhase } from '@/features/send-message';
import { providersQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { useStudioLocation } from '@/shared/config/location';
import { parseEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { parseFileRefDrag } from '@/shared/lib/file-ref-drag';
import { InputGroup, InputGroupAddon } from '@/shared/ui/input-group';
import { toast } from '@/shared/ui/toast';
import { RetryBanner, useRetrySignal } from '@/widgets/thread-run-status';
import { addComposerFiles } from '../model/add-composer-files';
import {
  agentDefaultEffort,
  agentEfforts,
  agentModelVerified,
  selectedEffort,
} from '../model/agent-effort';
import { composerUsage } from '../model/composer-context';
import type { ComposerPayload } from '../model/composer-doc';
import { clearComposerDraft, readComposerDraft } from '../model/composer-drafts';
import { type ComposerMode, composerModeItems, resolveComposerMode } from '../model/composer-mode';
import { executeComposerSlash, submitComposer } from '../model/composer-submit';
import {
  type ComposerDropPrompt,
  captureComposerDrop,
  filesFromPrompt,
  linksFromPrompt,
  promptLinksReady,
  refDropPrompt,
  resolvePromptLinks,
} from '../model/drop-prompt';
import { useComposerFileOptions } from '../model/file-source';
import { threadMentionOptions } from '../model/mention-source';
import { modelContextWindow } from '../model/model-context';
import { allowedAttachKinds, modelInputModalities } from '../model/model-input';
import { getPendingFile, prunePendingFiles, putPendingFile } from '../model/pending-files';
import type { SlashCommand } from '../model/slash-commands';
import { useReplyQuote } from '../model/use-reply-quote';
import { AutoReadButton } from './auto-read-button';
import { BackgroundAgentsStrip } from './background-agents-strip';
import {
  ComposerShortcutsHint,
  ComposerStreamHint,
  composerPasteIsHandled,
  composerPlaceholder,
  consumeComposerPaste,
  streamStatusLabel,
  WorktreeBindingBanner,
} from './composer-chrome';
import { ComposerEditor, type ComposerEditorHandle } from './composer-editor';
import { ComposerReplyPreview } from './composer-reply-preview';
import { ComposerStartControls } from './composer-start-controls';
import { ComposerTrailingControls } from './composer-trailing-controls';
import { ComposerDropOverlay } from './drop-overlay';
import { ThreadBindingBar } from './thread-binding-bar';
import { ThreadPlanBanner } from './thread-plan-banner';
import { VoiceInputButton } from './voice-input-button';
import { VoiceStatusBar } from './voice-status-bar';

export function ChatComposer({
  thread,
  agent,
  assistant = false,
}: {
  thread: Thread;
  agent: Agent;
  assistant?: boolean;
}) {
  const queryClient = useQueryClient();
  const { orgId } = useStudioLocation();
  const events = useThreadEvents(thread?.id ?? null);
  const providers = useQuery(providersQuery(getActiveOrgId() ?? '')).data ?? [];
  const modelId = agent?.modelId;
  const levels = agentEfforts(modelId, providers);
  const phase = useRunPhase(thread?.id ?? null);
  const streaming = phase === 'live' || phase === 'queued';
  const streamLabel = streamStatusLabel(phase);
  const retrying = useRetrySignal(thread?.id ?? null) !== null;
  const activeRunId =
    useSessionStore((state) => (thread ? (state.activeRuns[thread.id]?.runId ?? null) : null)) ??
    thread?.activeRun?.runId ??
    null;
  const hitl = pendingHitl(events);
  const [hasText, setHasText] = useState(() => Boolean(readComposerDraft(thread.id)?.payload.text));
  const [pendingTokens, setPendingTokens] = useState<string[]>(
    () => readComposerDraft(thread.id)?.payload.attachments ?? [],
  );
  const [sending, setSending] = useState(false);
  const [dropPrompt, setDropPrompt] = useState<ComposerDropPrompt | null>(null);
  const [mode, setMode] = useState<ComposerMode>(DEFAULT_MODE_ID);
  const editorRef = useRef<ComposerEditorHandle>(null);
  const [effort, setEffort] = useState<string | undefined>(undefined);
  const modelDefaultEffort = agentDefaultEffort(modelId, providers);
  const currentEffort = selectedEffort(
    levels,
    effort ?? agent?.effort ?? undefined,
    modelDefaultEffort,
  );
  const verified = agentModelVerified(modelId, providers);
  const disabled = sending || Boolean(hitl) || phase === 'parked';
  const contextWindow = modelContextWindow(modelId, providers);
  const modelIncomplete = contextWindow === 0;
  const usage = composerUsage(events, contextWindow);
  const inputModalities = modelInputModalities(modelId, providers);
  const allowed = allowedAttachKinds(inputModalities);
  const pendingNames = pendingTokens.flatMap((token) => {
    const file = getPendingFile(token);
    return file ? [file.name] : [];
  });
  const fileOptions = useComposerFileOptions(thread?.id ?? null, agent, pendingNames);
  const canSend = hasText || pendingTokens.length > 0;
  const isGroupThread = thread?.kind === 'group';
  const agents = useAgentStore((state) => state.items);
  const mentionOptions = threadMentionOptions(thread, agents);
  const { options: replyOptions } = useReplyQuote(thread);
  const placeholder = composerPlaceholder({
    hitl,
    streaming,
    parked: phase === 'parked',
    agentName: agent?.name ?? null,
    isGroup: Boolean(isGroupThread),
  });
  const worktreeBinding = useThreadWorktreeStore((state) =>
    thread ? state.byThread[thread.id] : undefined,
  );
  const unbindWorktree = useThreadWorktreeStore((state) => state.unbind);
  useEffect(() => {
    const next = selectedEffort(levels, effort ?? agent?.effort ?? undefined, modelDefaultEffort);
    if (next !== effort) {
      setEffort(next);
    }
  }, [levels, effort, agent?.effort, modelDefaultEffort]);
  const agentModes = agent?.modes ?? [];
  useEffect(() => {
    setMode(
      resolveComposerMode({
        scheduleMode: null,
        threadRunMode: thread?.runMode,
        agentDefaultModeId: agent?.defaultModeId,
        agentModes,
      }),
    );
  }, [thread?.runMode, agent?.defaultModeId, agentModes]);
  return (
    <div className="relative mx-auto w-full max-w-3xl px-4 pb-3" data-testid="chat-composer">
      <VoiceStatusBar />
      {streamLabel && !retrying ? <ComposerStreamHint label={streamLabel} /> : null}
      {retrying && thread ? <RetryBanner threadId={thread.id} /> : null}
      {thread ? <ThreadPlanBanner threadId={thread.id} /> : null}
      {thread ? <ThreadQueueStack threadId={thread.id} /> : null}
      {worktreeBinding && thread ? (
        <WorktreeBindingBanner
          branch={worktreeBinding.branch}
          onUnbind={() => unbindWorktree(thread.id)}
        />
      ) : null}
      <ComposerReplyPreview thread={thread} />
      <div className="relative">
        <InputGroup
          className="h-auto max-h-[50vh] overflow-hidden rounded-2xl shadow-black/10 shadow-sm transition-shadow duration-150 focus-within:shadow-md dark:shadow-black/50 dark:focus-within:shadow-black/60"
          onDragOver={(event) => {
            event.preventDefault();
          }}
          onDrop={handleComposerDrop}
          onPaste={(event) => {
            consumeComposerPaste(event, pendingNames, addFiles);
          }}
        >
          <BackgroundAgentsStrip
            threadId={thread.id}
            projectId={agent.orgId}
            parentAgentId={agent.id}
          />
          <ComposerEditor
            ref={editorRef}
            draftKey={thread.id}
            disabled={disabled}
            placeholder={placeholder}
            fileOptions={fileOptions.options}
            mentionOptions={mentionOptions}
            onChange={handleDraftChange}
            onSubmit={submit}
            onSlashCommand={runSlashCommand}
            shouldConsumePaste={(data) => composerPasteIsHandled(data, pendingNames)}
          />
          <InputGroupAddon align="block-end" className="justify-between gap-2 px-2 pb-2">
            <div className="flex min-w-0 items-center gap-0.5">
              <ComposerStartControls
                thread={thread}
                allowed={allowed}
                disabled={disabled}
                modeItems={composerModeItems(agentModes)}
                mode={mode}
                onModeChange={setMode}
                onPick={addFiles}
                assistant={assistant}
              />
            </div>
            <ComposerTrailingControls
              usage={usage}
              contextWindow={contextWindow}
              agentReady={Boolean(agent && thread)}
              modelId={agent?.modelId ?? null}
              disabled={disabled}
              orgId={orgId}
              agent={agent}
              hasEvents={events.length > 0}
              providers={providers}
              modelControls={!isGroupThread}
              currentEffort={currentEffort}
              levels={levels}
              onEffortChange={setEffort}
              verified={verified}
              showModelWarning={!assistant}
              modelIncomplete={modelIncomplete}
              streaming={streaming}
              canSend={canSend}
              hitl={hitl}
              threadId={thread?.id ?? null}
              activeRunId={activeRunId}
              onSubmit={submit}
            >
              <AutoReadButton />
              <VoiceInputButton providers={providers} onInsertText={insertVoiceText} />
            </ComposerTrailingControls>
          </InputGroupAddon>
        </InputGroup>
        {dropPrompt ? (
          <ComposerDropOverlay
            prompt={dropPrompt}
            onLink={linkDropPrompt}
            onAttach={attachDropPrompt}
            onCancel={cancelDropPrompt}
          />
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2 px-1 pt-1.5">
        <ThreadBindingBar orgId={orgId} thread={thread} agent={agent} />
        <ComposerShortcutsHint newline={!assistant} />
      </div>
    </div>
  );
  function handleDraftChange(next: ComposerPayload) {
    const nextHasText = next.text.trim().length > 0;
    setHasText((prev) => (prev === nextHasText ? prev : nextHasText));
    setPendingTokens((prev) => (sameTokens(prev, next.attachments) ? prev : [...next.attachments]));
    prunePendingFiles(next.attachments);
  }
  function handleComposerDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const dataTransfer = event.dataTransfer;
    const at = editorRef.current?.posAtPoint(event.clientX, event.clientY) ?? null;
    const entity = parseEntityRefDrag(dataTransfer);
    if (entity) {
      editorRef.current?.insertEntity(entity, at);
      return;
    }
    const drag = parseFileRefDrag(dataTransfer);
    if (drag) {
      setDropPrompt(refDropPrompt(drag, at));
      return;
    }
    if (!dataTransfer.types.includes('Files')) {
      return;
    }
    const prompt = captureComposerDrop(dataTransfer, at);
    if (!prompt) {
      return;
    }
    if (prompt.onlyDirectories) {
      if (!promptLinksReady(prompt)) {
        toast.add({ title: 'Path unavailable' });
        return;
      }
      editorRef.current?.insertFileLinks(linksFromPrompt(prompt), prompt.at);
      return;
    }
    setDropPrompt(prompt);
  }
  function linkDropPrompt() {
    if (!dropPrompt) {
      return;
    }
    const captured = dropPrompt;
    setDropPrompt(null);
    void resolvePromptLinks(captured, fetchSourceRoot)
      .then((links) => {
        editorRef.current?.insertFileLinks(links, captured.at);
      })
      .catch(() => {
        toast.add({ title: 'Path unavailable' });
      });
  }
  function fetchSourceRoot(sourceId: string): Promise<string> {
    return queryClient
      .fetchQuery({
        queryKey: sourceLocationQueryKey(sourceId),
        queryFn: () => getSourceLocation(sourceId),
      })
      .then((location) => {
        if (!location) {
          throw new Error('Source location unavailable');
        }
        return location.absoluteRoot;
      });
  }
  function attachDropPrompt() {
    if (!dropPrompt) {
      return;
    }
    const captured = dropPrompt;
    setDropPrompt(null);
    void filesFromPrompt(captured).then(addFiles);
  }
  function cancelDropPrompt() {
    setDropPrompt(null);
  }
  function addFiles(files: File[]) {
    const accepted = addComposerFiles(files, inputModalities);
    for (const file of accepted) {
      const token = crypto.randomUUID();
      putPendingFile(token, file);
      editorRef.current?.insertFileMention(file.name, undefined, token);
    }
  }
  function insertVoiceText(text: string) {
    editorRef.current?.insertPlainText(text);
    editorRef.current?.focus();
  }
  function submit() {
    if (!thread) {
      return;
    }
    const payload = editorRef.current?.getPayload() ?? { text: '', skills: [], attachments: [] };
    const files = payload.attachments.flatMap((token) => {
      const file = getPendingFile(token);
      return file ? [file] : [];
    });
    submitComposer({
      payload,
      files,
      threadId: thread.id,
      effort: isGroupThread ? undefined : currentEffort,
      mode,
      disabled,
      setSending,
      clear: () => {
        clearComposerDraft(thread.id);
        editorRef.current?.clear();
      },
      ...replyOptions,
    });
  }
  function runSlashCommand(command: SlashCommand) {
    if (!thread) {
      return;
    }
    void executeComposerSlash(command, {
      threadId: thread.id,
      disabled,
      setSending,
    });
  }
}
function sameTokens(current: readonly string[], next: readonly string[]): boolean {
  return current.length === next.length && current.every((token, index) => token === next[index]);
}
