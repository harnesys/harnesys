import { Undo2Icon, XIcon } from 'lucide-react';
import { type MouseEvent, useEffect, useState } from 'react';
import {
  type FileEntry,
  type GitDiscardTarget,
  type GitProjectChanges,
  SourceControlChangeList,
  SourceControlComposer,
  SourceControlHeader,
  useCommitDraftStore,
  useCommitSelection,
  useGitActions,
  useGitDiscard,
  useGitPanelStore,
  useGitStatus,
  useOpenGitDiff,
  useOpenGitHistory,
} from '@/features/source-control';
import { Button } from '@/shared/ui/button';

export function GitProjectPanel({ entry }: { entry: GitProjectChanges }) {
  const projectId = entry.project.id;
  const { files, groups } = entry;
  const status = useGitStatus(projectId);
  const openDiff = useOpenGitDiff();
  const openHistory = useOpenGitHistory();
  const { checkedPaths, toggleChecked, toggleAll } = useCommitSelection(files);
  const message = useCommitDraftStore((state) => state.messages[projectId] ?? '');
  const setMessage = useCommitDraftStore((state) => state.setMessage);
  const clearMessage = useCommitDraftStore((state) => state.clearMessage);
  const [amend, setAmend] = useState(false);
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
  } = useGitActions(projectId);
  const { discard, isPending: discardPending } = useGitDiscard();
  useEffect(() => {
    if (!focusRequest || focusRequest.projectId !== projectId) {
      return;
    }
    setFocusSignal(focusRequest.nonce);
    useGitPanelStore.getState().clearCommitFocus(focusRequest.nonce);
  }, [focusRequest, projectId]);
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
    openDiff(projectId, path);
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
  const canCommit =
    checkedPaths.size > 0 &&
    message.trim().length > 0 &&
    files.length > 0 &&
    !commitMutation.isPending &&
    !pushMutation.isPending;
  const runCommit = (push: boolean) => {
    if (!canCommit) {
      return;
    }
    commitMutation.mutate(
      { message: message.trim(), paths: [...checkedPaths], amend },
      {
        onSuccess: () => {
          clearMessage(projectId);
          setAmend(false);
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
      branch={status?.branch ?? entry.branch}
      detached={status?.detached ?? false}
      ahead={status?.ahead ?? entry.ahead}
      behind={status?.behind ?? entry.behind}
      hasRemote={status ? Boolean(status.remote) : entry.remote}
      isFetching={fetchMutation.isPending}
      onFetch={() => fetchMutation.mutate()}
      onPull={() => pullMutation.mutate()}
      onPush={() => pushMutation.mutate()}
      onHistory={() => openHistory(projectId)}
    />
  );
  return (
    <div
      className="flex h-full min-h-0 w-full min-w-0 max-w-full flex-1 flex-col gap-0.5 overflow-hidden"
      data-testid={`git-panel-${projectId}`}
    >
      {entry.truncated ? (
        <div className="mx-2 shrink-0 py-1 text-[10px] text-status-warn">
          Large repo — change list may be incomplete.
        </div>
      ) : null}
      {selectedPaths.size > 0 ? (
        <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-1 bg-sidebar-accent/25 px-2 py-1">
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
        groups={groups}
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
        onMessageChange={(value) => setMessage(projectId, value)}
        onGenerate={() =>
          generateMutation.mutate([...checkedPaths], {
            onSuccess: (result) => setMessage(projectId, result.message),
          })
        }
        generatePending={generateMutation.isPending}
        amend={amend}
        onAmendChange={setAmend}
        headSha={status?.head ?? entry.head}
        checkedCount={checkedPaths.size}
        totalCount={files.length}
        canCommit={canCommit}
        commitPending={commitMutation.isPending}
        onCommit={() => runCommit(false)}
        canPush={status ? Boolean(status.remote) : entry.remote}
        pushPending={pushMutation.isPending}
        onCommitPush={() => runCommit(true)}
        focusSignal={focusSignal}
        amendId={`source-control-amend-${projectId}`}
        branchBar={branchBar}
      />
    </div>
  );
}
