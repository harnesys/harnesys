import type {
  BoardTransferBoard,
  BoardTransferWorkflowSnapshot,
  IssueBoardPublic,
} from '@harnesys/contracts';
import { BoardImportMappingSchema } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useIssueBoardStore, useIssueLabelStore } from '@/entities/issue';
import {
  executionProfilesQuery,
  importIssueBoard,
  LOCAL_EXECUTION_PROFILE_ID,
  listIssueLabels,
  orgActorsQuery,
  orgDepartmentsQuery,
} from '@/shared/api';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
import {
  activeImportActors,
  activeImportAgentActors,
  type BoardImportChoices,
  buildBoardImportMapping,
  initialBoardImportChoices,
  missingBoardImportChoices,
} from '../model/board-import-mapping';
import { BoardImportSections } from './board-import-sections';

export interface BoardImportDialogData {
  orgId: string;
  board: BoardTransferBoard;
  sourceLabel?: string;
  workflows?: BoardTransferWorkflowSnapshot[];
}

export function openBoardImportDialog(
  orgId: string,
  board: BoardTransferBoard,
  options: { sourceLabel?: string; workflows?: BoardTransferWorkflowSnapshot[] } = {},
): Promise<IssueBoardPublic | null> {
  return dialog.open(BoardImportDialog, {
    title: 'Import board',
    description: options.sourceLabel
      ? `${options.sourceLabel} · map referenced people, agents, labels and units`
      : 'Map referenced people, agents, labels and units',
    data: {
      orgId,
      board,
      ...(options.sourceLabel ? { sourceLabel: options.sourceLabel } : {}),
      ...(options.workflows && options.workflows.length > 0
        ? { workflows: options.workflows }
        : {}),
    },
    layoutKey: 'board-import',
    className: 'sm:max-h-[80vh] sm:max-w-2xl',
    testId: 'board-import-dialog',
  });
}

function BoardImportDialog({
  onResolve,
  data,
}: DialogComponentProps<IssueBoardPublic | null, BoardImportDialogData>) {
  const queryClient = useQueryClient();
  const orgId = data?.orgId ?? '';
  const board = data?.board;
  const workflows = data?.workflows;
  const upsertBoard = useIssueBoardStore((state) => state.upsert);
  const actorsQuery = useQuery({ ...orgActorsQuery(orgId), enabled: Boolean(orgId) });
  const departmentsQuery = useQuery({ ...orgDepartmentsQuery(orgId), enabled: Boolean(orgId) });
  const profilesQuery = useQuery({ ...executionProfilesQuery(orgId), enabled: Boolean(orgId) });
  const labelsQuery = useQuery({
    queryKey: ['desk', 'labels', orgId],
    queryFn: () => listIssueLabels(orgId),
    enabled: Boolean(orgId),
  });
  const actors = actorsQuery.data?.items ?? [];
  const departments = departmentsQuery.data?.items ?? [];
  const profiles = profilesQuery.data?.items ?? [];
  const labels = labelsQuery.data ?? [];
  const ready =
    !actorsQuery.isPending &&
    !departmentsQuery.isPending &&
    !profilesQuery.isPending &&
    !labelsQuery.isPending;
  const loadError =
    actorsQuery.isError || departmentsQuery.isError || profilesQuery.isError || labelsQuery.isError;
  const profileOptions = profiles.some((profile) => profile.id === LOCAL_EXECUTION_PROFILE_ID)
    ? profiles
    : [{ id: LOCAL_EXECUTION_PROFILE_ID, name: 'Local' }, ...profiles];
  const [name, setName] = useState(board?.name ?? '');
  const [choices, setChoices] = useState<BoardImportChoices>(() => emptyChoices(board));
  const [initialized, setInitialized] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!board || initialized || !ready) {
      return;
    }
    setChoices(
      initialBoardImportChoices(board, {
        actors,
        labels,
        departments,
        profiles: profileOptions,
      }),
    );
    setInitialized(true);
  }, [board, initialized, ready, actors, labels, departments, profileOptions]);

  if (!board) {
    return null;
  }
  const activeActors = activeImportActors(actors);
  const agentActors = activeImportAgentActors(actors);
  const incomplete = missingBoardImportChoices(board, choices);
  const hasReferences =
    board.references.actors.length > 0 ||
    board.references.agents.length > 0 ||
    board.references.labels.length > 0 ||
    board.references.departments.length > 0 ||
    board.references.executionProfiles.length > 0;
  const canSubmit =
    ready && initialized && !submitting && name.trim().length > 0 && incomplete.total === 0;

  const setChoice = (group: keyof BoardImportChoices, sourceId: string, value: string) => {
    setChoices((prev) => ({ ...prev, [group]: { ...prev[group], [sourceId]: value } }));
  };

  const submit = async () => {
    if (!canSubmit) {
      return;
    }
    const parsedMapping = BoardImportMappingSchema.safeParse(
      buildBoardImportMapping(board, choices),
    );
    if (!parsedMapping.success) {
      toast.add({
        title: 'Import mapping is incomplete',
        description: 'Check every referenced agent, label, unit and profile.',
        type: 'error',
      });
      return;
    }
    setSubmitting(true);
    try {
      const created = await importIssueBoard(orgId, {
        board,
        ...(workflows && workflows.length > 0 ? { workflows } : {}),
        name: name.trim(),
        mapping: parsedMapping.data,
      });
      upsertBoard(created);
      const nextLabels = await listIssueLabels(orgId);
      useIssueLabelStore.getState().replaceAll(nextLabels);
      await queryClient.invalidateQueries({ queryKey: ['desk', 'labels', orgId] });
      await queryClient.invalidateQueries({ queryKey: ['desk', 'boards', orgId] });
      toast.add({ title: `Board "${created.name}" imported` });
      onResolve?.(created);
    } catch (error) {
      toast.add({
        title: 'Board import failed',
        description: error instanceof Error ? error.message : 'Could not import board',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="rounded border px-1.5 py-0 font-mono text-[10px]">
            {board.statuses.length} columns
          </span>
          <span className="rounded border px-1.5 py-0 font-mono text-[10px]">
            {board.rules.length} rules
          </span>
          {board.description ? <span className="truncate">{board.description}</span> : null}
        </div>
        <Field>
          <FieldLabel htmlFor="board-import-name">Board name</FieldLabel>
          <Input
            id="board-import-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            data-testid="board-import-name"
            autoFocus
          />
        </Field>
        {!ready ? (
          <p className="text-muted-foreground text-xs">
            Loading people, agents, labels, units and profiles…
          </p>
        ) : null}
        {ready && loadError ? (
          <p className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-red-700 text-xs dark:text-red-400">
            Some organization data could not be loaded. Close the dialog and open it again to retry.
          </p>
        ) : null}
        <BoardImportSections
          board={board}
          choices={choices}
          activeActors={activeActors}
          agentActors={agentActors}
          labels={labels}
          departments={departments}
          profiles={profileOptions}
          onChange={setChoice}
        />
        {initialized && incomplete.total > 0 ? (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-amber-700 text-xs dark:text-amber-400">
            Map {incomplete.total} remaining reference
            {incomplete.total === 1 ? '' : 's'} to import this board.
          </p>
        ) : null}
        {initialized && !hasReferences ? (
          <p className="text-muted-foreground text-xs">
            This board has no rules that reference people, agents, labels, units or profiles — it
            can be imported as is.
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!canSubmit}
          data-testid="board-import-submit"
          onClick={() => {
            void submit();
          }}
        >
          {submitting ? 'Importing…' : 'Import board'}
        </Button>
      </DialogFooter>
    </div>
  );
}

function emptyChoices(board: BoardTransferBoard | undefined): BoardImportChoices {
  const ids = (refs: readonly { id: string }[] | undefined) =>
    Object.fromEntries((refs ?? []).map((ref) => [ref.id, '']));
  return {
    actors: ids(board?.references.actors),
    agents: ids(board?.references.agents),
    labels: ids(board?.references.labels),
    departments: ids(board?.references.departments),
    executionProfiles: ids(board?.references.executionProfiles),
  };
}
