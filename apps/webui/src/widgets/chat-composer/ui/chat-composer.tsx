// biome-ignore-all lint/style/noExcessiveLinesPerFile: composer state and action wiring live together here
import { DEFAULT_MODE_ID, type SessionEvent } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { Agent } from '@/entities/agent';
import { agentCompactionMarks, primaryModelIdOf, useAgentStore } from '@/entities/agent';
import { approvalsQuery, pendingAgentChangeOf } from '@/entities/approval';
import { useSessionStore } from '@/entities/session';
import type { Thread } from '@/entities/thread';
import { useThreadWorktreeStore } from '@/entities/thread';
import { requestSkillCreation } from '@/features/manage-org-skills/model/create-skill-flow';
import { proposeSkillImprovement } from '@/features/manage-org-skills/model/improve-skill-flow';
import { mutateThread } from '@/features/manage-thread-members';
import { ThreadQueueStack } from '@/features/message-queue';
import { pendingHitl, useRunPhase } from '@/features/send-message';
import { providersQuery, updateThreadMeta } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { getSourceLocation, sourceLocationQueryKey } from '@/shared/api/source-location';
import { useStudioLocation } from '@/shared/config/location';
import { subscribeComposerInsert } from '@/shared/lib/composer-insert';
import { InputGroup, InputGroupAddon } from '@/shared/ui/input-group';
import { toast } from '@/shared/ui/toast';
import { useVoiceSource } from '@/shared/ui/voice-source-menu';
import { RetryBanner, useRetrySignal } from '@/widgets/thread-run-status';
import { addComposerFiles } from '../model/add-composer-files';
import { useComposerUsage } from '../model/composer-context';
import type { ComposerPayload } from '../model/composer-doc';
import { readComposerDraft } from '../model/composer-drafts';
import { type ComposerMode, composerModeItems, resolveComposerMode } from '../model/composer-mode';
import { handleComposerDropEvent } from '../model/drop-handler';
import {
  type ComposerDropPrompt,
  filesFromPrompt,
  promptAttachReady,
  promptLinksReady,
  resolvePromptLinks,
} from '../model/drop-prompt';
import { runEditorSlashCommand, submitEditorComposer } from '../model/editor-submit';
import { useComposerFileOptions } from '../model/file-source';
import { threadMentionOptions } from '../model/mention-source';
import { modelContextWindow } from '../model/model-context';
import { allowedAttachKinds, modelInputModalities } from '../model/model-input';
import { getPendingFile, prunePendingFiles, putPendingFile } from '../model/pending-files';
import type { PromptPickerScope } from '../model/prompt-picker-source';
import type { SlashCommand } from '../model/slash-commands';
import { useComposerEnhance } from '../model/use-composer-enhance';
import { useReplyQuote } from '../model/use-reply-quote';
import { useVoiceInput, useVoiceThreadReset } from '../model/voice-input';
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
import { ComposerEnhanceButton, ComposerEnhanceError } from './composer-enhance-button';
import { ComposerModelsButton } from './composer-models-button';
import { ComposerReplyPreview } from './composer-reply-preview';
import { ComposerStartControls } from './composer-start-controls';
import { ComposerTrailingControls } from './composer-trailing-controls';
import { ComposerDropOverlay } from './drop-overlay';
import type { PickerAnchor } from './picker-menu';
import { ThreadBindingBar } from './thread-binding-bar';
import { ThreadPlanBanner } from './thread-plan-banner';
import { VoiceInputButton } from './voice-input-button';
import { VoiceInputStatus } from './voice-input-status';
import { VoiceStatusBar } from './voice-status-bar';

function startSkillImprovement(threadId: string | undefined, skillName: string): void {
  if (!threadId) {
    return;
  }
  void proposeSkillImprovement(threadId, skillName).catch((error) => {
    toast.add({
      title: 'Could not start skill update',
      description: error instanceof Error ? error.message : 'Request failed',
    });
  });
}
function startSkillCreation(threadId: string | undefined): void {
  if (!threadId) {
    return;
  }
  void requestSkillCreation(threadId).catch((error) => {
    toast.add({
      title: 'Could not start skill creation',
      description: error instanceof Error ? error.message : 'Request failed',
    });
  });
}

export function ChatComposer(props: { thread: Thread; agent: Agent | null; assistant?: boolean }) {
  if (props.thread.kind === 'workflow') {
    return (
      <div
        className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-3"
        data-testid="chat-composer-read-only"
      >
        <div className="rounded-xl border border-dashed px-3 py-2.5 text-center text-muted-foreground text-xs">
          Workflow step transcript is read-only.
        </div>
      </div>
    );
  }
  return (
    <ChatComposerInner
      thread={props.thread}
      agent={props.agent}
      assistant={props.assistant ?? false}
    />
  );
}

const EMPTY_EVENTS: SessionEvent[] = [];

function ChatComposerInner({
  thread,
  agent,
  assistant = false,
}: {
  thread: Thread;
  agent: Agent | null;
  assistant?: boolean;
}) {
  const queryClient = useQueryClient();
  const { orgId } = useStudioLocation();
  const promptScope: PromptPickerScope = {
    orgId: orgId ?? agent?.orgId ?? '',
    ...(agent ? { agentId: agent.id } : {}),
  };
  const providers = useQuery(providersQuery(getActiveOrgId() ?? '')).data ?? [];
  const modelId = primaryModelIdOf(agent?.primaryModel, providers);
  const phase = useRunPhase(thread?.id ?? null);
  const approvals = useQuery(approvalsQuery(orgId ?? '')).data?.items;
  const waitingApproval = pendingAgentChangeOf(approvals, thread?.id ?? '') !== null;
  const streaming = phase === 'live' || phase === 'queued';
  const streamLabel = streamStatusLabel(phase);
  const retrying = useRetrySignal(thread?.id ?? null) !== null;
  const selectedActiveRunId = useSessionStore((state) =>
    thread ? (state.activeRuns[thread.id]?.runId ?? null) : null,
  );
  const activeRunId = activeRunIdOf(selectedActiveRunId, thread);
  const hitl = useSessionStore((state) =>
    thread ? pendingHitl(state.events[thread.id] ?? EMPTY_EVENTS) : null,
  );
  const [hasText, setHasText] = useState(() => Boolean(readComposerDraft(thread.id)?.payload.text));
  const [pendingTokens, setPendingTokens] = useState<string[]>(
    () => readComposerDraft(thread.id)?.payload.attachments ?? [],
  );
  const [sending, setSending] = useState(false);
  const [dropPrompt, setDropPrompt] = useState<ComposerDropPrompt | null>(null);
  const [mode, setMode] = useState<ComposerMode>(DEFAULT_MODE_ID);
  const editorRef = useRef<ComposerEditorHandle>(null);
  const {
    enhancing,
    error: enhanceError,
    enhance,
    cancel,
    clearError,
  } = useComposerEnhance(promptScope.orgId, editorRef);
  const voiceSource = useVoiceSource('transcription', providers);
  const voiceInput = useVoiceInput({
    source: voiceSource.source,
    onPreview: (text) => editorRef.current?.setVoiceText(text),
    onCommit: () => editorRef.current?.commitVoiceText(),
    onCancel: () => editorRef.current?.cancelVoiceText(),
  });
  useVoiceThreadReset(thread, voiceInput);
  const disabled = sending || Boolean(hitl) || phase === 'parked';
  const contextWindow = modelContextWindow(modelId, providers);
  const modelIncomplete = isModelIncomplete(agent, contextWindow);
  const usage = useComposerUsage(thread?.id ?? null, contextWindow);
  const compaction = agentCompactionMarks(agent, modelId, providers, contextWindow);
  const inputModalities = modelInputModalities(modelId, providers);
  const allowed = allowedAttachKinds(inputModalities);
  const pendingNames = pendingFileNames(pendingTokens);
  const fileOptions = useComposerFileOptions(thread?.id ?? null, agent, pendingNames);
  const canSend = hasText || pendingTokens.length > 0;
  const isGroupThread = thread?.kind === 'group';
  const agents = useAgentStore((state) => state.items);
  const mentionOptions = threadMentionOptions(thread, agents);
  const { options: replyOptions } = useReplyQuote(thread);
  const persistMode = (next: ComposerMode) => {
    setMode(next);
    if (next === thread.runMode) {
      return;
    }
    void mutateThread(() => updateThreadMeta(thread.id, { runMode: next }));
  };
  const placeholder = composerPlaceholder({
    hitl,
    streaming,
    parked: phase === 'parked',
    waitingApproval,
    agentName: agent?.name ?? null,
    isGroup: Boolean(isGroupThread),
  });
  const worktreeBinding = useThreadWorktreeStore((state) =>
    thread ? state.byThread[thread.id] : undefined,
  );
  const unbindWorktree = useThreadWorktreeStore((state) => state.unbind);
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
  useEffect(
    () =>
      subscribeComposerInsert(thread.id, (payload) => {
        const editor = editorRef.current;
        if (!editor) {
          return;
        }
        if (payload.type === 'text') {
          const current = editor.getPayload().text;
          const separated =
            current.length > 0 && !current.endsWith('\n') && !payload.text.startsWith('\n')
              ? `\n${payload.text}`
              : payload.text;
          editor.insertPlainText(separated);
          if (payload.skills?.length) {
            editor.insertSkills(payload.skills);
          }
          editor.focus();
          return;
        }
        editor.insertPreviewElement(payload.label, payload.context, payload.href);
        editor.focus();
      }),
    [thread.id],
  );
  return (
    <div
      className="relative z-10 mx-auto w-full max-w-3xl shrink-0 px-4 pb-3"
      data-testid="chat-composer"
    >
      <VoiceStatusBar />
      <VoiceInputStatus voice={voiceInput} />
      {streamLabel && !retrying ? <ComposerStreamHint label={streamLabel} /> : null}
      {retrying && thread ? <RetryBanner threadId={thread.id} /> : null}
      {thread ? <ThreadPlanBanner threadId={thread.id} /> : null}
      {thread ? <ThreadQueueStack threadId={thread.id} /> : null}
      {enhanceError ? <ComposerEnhanceError message={enhanceError} onDismiss={clearError} /> : null}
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
          onDrop={(event) =>
            handleComposerDropEvent({
              event,
              editor: editorRef.current,
              setDropPrompt: queueDropPrompt,
            })
          }
          onPaste={(event) => {
            consumeComposerPaste(event, pendingNames, addFiles);
          }}
        >
          {agent ? (
            <BackgroundAgentsStrip
              key={thread.id}
              threadId={thread.id}
              projectId={agent.orgId}
              parentAgentId={agent.id}
            />
          ) : null}
          <ComposerEditor
            ref={editorRef}
            draftKey={thread.id}
            disabled={disabled}
            readOnly={enhancing}
            placeholder={placeholder}
            fileOptions={fileOptions.options}
            mentionOptions={mentionOptions}
            onChange={handleDraftChange}
            onSubmit={submit}
            onSlashCommand={runSlashCommand}
            onImproveSkill={(skillName) => {
              startSkillImprovement(thread?.id, skillName);
            }}
            onCreateSkillWithAgent={() => {
              startSkillCreation(thread?.id);
            }}
            promptScope={promptScope}
            shouldConsumePaste={(data) => composerPasteIsHandled(data, pendingNames)}
            cornerAction={
              <ComposerEnhanceButton
                disabled={disabled}
                hasText={hasText}
                pending={enhancing}
                onEnhance={enhance}
                onCancel={cancel}
              />
            }
          />
          <InputGroupAddon align="block-end" className="justify-between gap-2 px-2 pb-2">
            <div className="flex min-w-0 flex-1 items-center gap-0.5">
              <ComposerStartControls
                allowed={allowed}
                disabled={disabled || enhancing}
                modeItems={composerModeItems(agentModes)}
                mode={mode}
                onModeChange={persistMode}
                onPick={addFiles}
                onOpenPrompts={openPromptPicker}
                onOpenSkills={openSkillPicker}
                assistant={assistant}
              />
            </div>
            <ComposerTrailingControls
              usage={usage}
              compaction={compaction}
              contextWindow={contextWindow}
              agentReady={Boolean(agent && thread)}
              modelId={modelId}
              disabled={disabled || enhancing}
              providers={providers}
              modelIncomplete={modelIncomplete}
              streaming={streaming}
              canSend={canSend}
              hitl={hitl}
              threadId={thread?.id ?? null}
              activeRunId={activeRunId}
              onSubmit={submit}
              modelsButton={<ComposerModelsButton agent={agent} />}
            >
              <AutoReadButton />
              <VoiceInputButton voice={voiceInput} hasSource={Boolean(voiceSource.source)} />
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
      <div className="flex min-w-0 flex-col gap-1.5 px-1 pt-1.5 sm:flex-row sm:items-center sm:justify-between">
        <ThreadBindingBar orgId={orgId} thread={thread} agent={agent} />
        <div className="hidden min-w-0 sm:flex">
          <ComposerShortcutsHint newline={!assistant} />
        </div>
      </div>
    </div>
  );
  function handleDraftChange(next: ComposerPayload) {
    const nextHasText = next.text.trim().length > 0;
    setHasText((prev) => (prev === nextHasText ? prev : nextHasText));
    setPendingTokens((prev) => (sameTokens(prev, next.attachments) ? prev : [...next.attachments]));
    prunePendingFiles(next.attachments);
  }
  function queueDropPrompt(prompt: ComposerDropPrompt | null) {
    if (prompt) {
      const canLink = promptLinksReady(prompt);
      const canAttach = promptAttachReady(prompt);
      if (canLink !== canAttach) {
        if (canLink) {
          linkDropPrompt(prompt);
        } else {
          attachDropPrompt(prompt);
        }
        return;
      }
    }
    setDropPrompt(prompt);
  }
  function linkDropPrompt(captured = dropPrompt) {
    if (!captured) {
      return;
    }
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
        if (!location || location.path === null) {
          throw new Error('Source location unavailable');
        }
        return location.path;
      });
  }
  function attachDropPrompt(captured = dropPrompt) {
    if (!captured) {
      return;
    }
    setDropPrompt(null);
    void filesFromPrompt(captured).then(addFiles);
  }
  function cancelDropPrompt() {
    setDropPrompt(null);
  }
  function addFiles(files: File[], pastedText?: File) {
    const accepted = addComposerFiles(files, inputModalities);
    for (const file of accepted) {
      const token = crypto.randomUUID();
      putPendingFile(token, file, { editableText: file === pastedText });
      editorRef.current?.insertFileMention(file.name, undefined, token);
    }
  }
  function submit() {
    if (!thread) {
      return;
    }
    submitEditorComposer({
      editor: editorRef.current,
      threadId: thread.id,
      mode,
      disabled,
      setSending,
      replyOptions,
    });
  }
  function runSlashCommand(command: SlashCommand) {
    if (!thread) {
      return;
    }
    runEditorSlashCommand({ command, threadId: thread.id, disabled, setSending });
  }
  function openPromptPicker(anchor: PickerAnchor) {
    editorRef.current?.openPromptPicker(anchor);
  }
  function openSkillPicker(anchor: PickerAnchor) {
    editorRef.current?.openSkillPicker(anchor);
  }
}
function activeRunIdOf(selected: string | null, thread: Thread): string | null {
  return selected ?? thread.activeRun?.runId ?? null;
}
function isModelIncomplete(agent: Agent | null, contextWindow: number): boolean {
  return agent !== null && contextWindow === 0;
}
function pendingFileNames(tokens: readonly string[]): string[] {
  const names: string[] = [];
  for (const token of tokens) {
    const file = getPendingFile(token);
    if (file) {
      names.push(file.name);
    }
  }
  return names;
}
function sameTokens(current: readonly string[], next: readonly string[]): boolean {
  return current.length === next.length && current.every((token, index) => token === next[index]);
}
