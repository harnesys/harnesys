import { Undo2Icon, XIcon } from 'lucide-react';
import { type MouseEvent, useEffect, useState } from 'react';
import { openGitHooksDialog } from '@/features/git-hooks';
import {
  type FileEntry,
  type GitDiscardTarget,
  type GitProjectChanges,
  gitEntryKey,
  SourceControlChangeList,
  SourceControlComposer,
  SourceControlHeader,
  useAmendHead,
  useCommitDraftStore,
  useCommitSelection,
  useGitActions,
  useGitDiscard,
  useGitPanelStore,
  useOpenGitDiff,
  useOpenGitHistory,
} from '@/features/source-control';
import { Button } from '@/shared/ui/button';

export function GitProjectPanel({ entry }: { entry: GitProjectChanges }) {
  const projectId = entry.project.id;
  const scope = entry.scope;
  const worktreeId = entry.worktree?.id;
  const draftKey = entry.worktree ? gitEntryKey(entry) : projectId;
  const { files } = entry;
  const openDiff = useOpenGitDiff();
  const openHistory = useOpenGitHistory();
  const { checkedPaths, toggleChecked, toggleAll } = useCommitSelection(files);
  const message = useCommitDraftStore((state) => state.messages[draftKey] ?? '');
  const setMessage = useCommitDraftStore((state) => state.setMessage);
  const clearMessage = useCommitDraftStore((state) => state.clearMessage);
  const {
    amend,
    amendPending,
    headMessage: amendHeadMessage,
    handleAmendChange,
    resetAmend,
  } = useAmendHead({
    projectId,
    scope,
    draftKey,
    headSha: entry.head,
    message,
    onChangeMessage: (value) => setMessage(draftKey, value),
  });
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [focusSignal, setFocusSignal] = useState(0);
  const focusRequest = useGitPanelStore((state) => state.focusRequest);
  const {
    stageMutation,
    unstageMutation,
    commitMutation,
    generateMutation,
    fetchMutation,
    pullMutation,
    pushMutation,
  } = useGitActions(projectId, scope);
  const { discard, isPending: discardPending } = useGitDiscard(scope);
  useEffect(() => {
    if (
      !focusRequest ||
      focusRequest.projectId !== projectId ||
      (focusRequest.worktreeId ?? null) !== (worktreeId ?? null)
    ) {
      return;
    }
    setFocusSignal(focusRequest.nonce);
    useGitPanelStore.getState().clearCommitFocus(focusRequest.nonce);
  }, [focusRequest, projectId, worktreeId]);
  useEffect(() => {
    setSelectedPaths((prev) => {
      const visible = new Set(files.map((file) => file.path));
      const next = new Set([...prev].filter((path) => visible.has(path)));
      return next.size === prev.size ? prev : next;
    });
  }, [files]);
  const selectRow = (path: string, event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(path)) {
          next.delete(path);
        } else {
          next.add(path);
        }
        return next;
      });
      return;
    }
    setSelectedPaths(new Set([path]));
    openDiff(projectId, path, scope);
  };
  const discardFiles = async (entries: FileEntry[]) => {
    const target: GitDiscardTarget = { projectId, files: entries };
    const discarded = await discard([target]);
    if (discarded) {
      const names = new Set(entries.map((item) => item.path));
      setSelectedPaths((prev) => new Set([...prev].filter((path) => !names.has(path))));
    }
  };
  const selectedEntries = files.filter((file) => selectedPaths.has(file.path));
  const trimmedMessage = message.trim();
  const hasCheckedFiles = checkedPaths.size > 0 && files.length > 0;
  const amendMessageChanged =
    amendHeadMessage === null || trimmedMessage !== amendHeadMessage.trim();
  const hasAmendWork = hasCheckedFiles || amendMessageChanged;
  const canCommit =
    trimmedMessage.length > 0 &&
    (amend ? Boolean(entry.head) && !amendPending && hasAmendWork : hasCheckedFiles) &&
    !commitMutation.isPending &&
    !pushMutation.isPending;
  const runCommit = (push: boolean) => {
    if (!canCommit) {
      return;
    }
    commitMutation.mutate(
      { message: trimmedMessage, paths: [...checkedPaths], amend },
      {
        onSuccess: () => {
          clearMessage(draftKey);
          resetAmend();
          setSelectedPaths(new Set());
          if (push) {
            pushMutation.mutate();
          }
        },
      },
    );
  };
  const branchBar = (
    <SourceControlHeader
      sourceId={projectId}
      worktreeId={worktreeId}
      branch={entry.branch}
      detached={entry.branch === null && entry.head !== null}
      ahead={entry.ahead}
      behind={entry.behind}
      hasRemote={entry.remote}
      isFetching={fetchMutation.isPending}
      onFetch={() => fetchMutation.mutate()}
      onPull={() => pullMutation.mutate()}
      onPush={() => pushMutation.mutate()}
      onHistory={() => openHistory(projectId, scope)}
      onHooks={() =>
        openGitHooksDialog({
          sourceId: projectId,
          sourceName: entry.project.name,
          branch: entry.branch,
          worktreeId,
          scope,
        })
      }
    />
  );
  return (
    <div
      className="flex h-full min-h-0 w-full min-w-0 max-w-full flex-1 flex-col gap-0.5 overflow-hidden"
      data-testid={worktreeId ? `git-panel-${projectId}-${worktreeId}` : `git-panel-${projectId}`}
    >
      {selectedPaths.size > 0 ? (
        <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-1 py-1 pl-1">
          <span className="min-w-0 truncate text-[10px] text-sidebar-foreground/75 tabular-nums">
            {selectedPaths.size} selected
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto h-5 px-1 text-[10px] text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
            onClick={() => setSelectedPaths(new Set())}
          >
            <XIcon className="size-3" />
            Clear
          </Button>
          <Button
            variant="destructive"
            size="xs"
            className="h-5 bg-transparent px-1.5 text-[10px] hover:bg-destructive/15"
            disabled={discardPending}
            data-testid="git-revert-selected"
            onClick={() => {
              void discardFiles(selectedEntries);
            }}
          >
            <Undo2Icon className="size-3" />
            Discard
          </Button>
        </div>
      ) : null}
      <SourceControlChangeList
        files={files}
        selectedPaths={selectedPaths}
        checkedPaths={checkedPaths}
        onSelect={selectRow}
        onToggleChecked={toggleChecked}
        onToggleAll={toggleAll}
        onStage={(paths) => stageMutation.mutate(paths)}
        onUnstage={(paths) => unstageMutation.mutate(paths)}
        onDiscard={(entries) => {
          void discardFiles(entries);
        }}
      />
      <SourceControlComposer
        message={message}
        onMessageChange={(value) => setMessage(draftKey, value)}
        onGenerate={() => {
          let accumulated = '';
          setMessage(draftKey, '');
          generateMutation.mutate(
            {
              paths: [...checkedPaths],
              onDelta: (text) => {
                accumulated += text;
                setMessage(draftKey, accumulated);
              },
            },
            { onSuccess: (result) => setMessage(draftKey, result.message) },
          );
        }}
        generatePending={generateMutation.isPending}
        amend={amend}
        amendPending={amendPending}
        onAmendChange={handleAmendChange}
        headSha={entry.head}
        checkedCount={checkedPaths.size}
        totalCount={files.length}
        canCommit={canCommit}
        commitPending={commitMutation.isPending}
        onCommit={() => runCommit(false)}
        canPush={entry.remote}
        pushPending={pushMutation.isPending}
        onCommitPush={() => runCommit(true)}
        focusSignal={focusSignal}
        amendId={`source-control-amend-${projectId}`}
        branchBar={branchBar}
      />
    </div>
  );
}
