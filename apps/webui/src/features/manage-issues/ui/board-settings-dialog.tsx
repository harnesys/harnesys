import type { UpdateIssueBoardBody } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { Columns3Icon, TagIcon, WorkflowIcon } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ActorPicker, type ActorPickerEntry, actorPickerGroups } from '@/entities/actor';
import { useAgentStore } from '@/entities/agent';
import { useIssueBoardStore, useIssueLabelStore } from '@/entities/issue';
import {
  composePrefillFromBoard,
  openComposeTeamPresetDialog,
  openSavePresetDialog,
} from '@/features/preset-marketplace';
import { exportIssueBoardDocument, orgActorsQuery, orgDepartmentsQuery } from '@/shared/api';
import { downloadJson } from '@/shared/lib/download-json';
import { limitText, parseOptionalLimit } from '@/shared/lib/limit-input';
import { alert, type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { ColorPicker } from '@/shared/ui/color-picker';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { IconPicker } from '@/shared/ui/icon-picker';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { BOARD_ICON_SUGGESTIONS, DEFAULT_BOARD_ICON } from '../model/board-icons';
import { deleteIssueBoardCascade, updateIssueBoardRecord } from '../model/boards';
import { errorMessage } from '../model/issue-errors';
import { BoardDangerZone } from './board-danger-zone';
import { BoardRulesEditor } from './board-rules-editor';
import { BoardStatusesEditor } from './board-statuses-editor';
import { LabelsManager } from './label-editor/labels-manager';

export type BoardSettingsResult = 'saved' | 'created' | 'archived' | 'removed';

export interface BoardSettingsData {
  orgId: string;
  boardId: string;
  mode: 'edit' | 'create';
}

export function openBoardSettingsDialog(orgId: string, boardId: string) {
  return dialog.open(BoardSettingsDialog, {
    title: 'Board settings',
    data: { orgId, boardId, mode: 'edit' },
    layoutKey: 'board-settings',
    className: 'sm:max-w-xl',
  });
}

export function openBoardCreateSettingsDialog(orgId: string, boardId: string) {
  return dialog.open(BoardSettingsDialog, {
    title: 'New board',
    description: 'Name the board and set up its columns, color and automation.',
    data: { orgId, boardId, mode: 'create' },
    layoutKey: 'board-create',
    className: 'sm:max-w-lg',
  });
}

export function BoardSettingsDialog({
  onResolve,
  data,
}: DialogComponentProps<BoardSettingsResult, BoardSettingsData>) {
  const orgId = data?.orgId ?? '';
  const boardId = data?.boardId ?? '';
  const creating = data?.mode === 'create';
  const board = useIssueBoardStore((state) => state.boardById(boardId));
  const agents = useAgentStore(
    useShallow((state) => state.items.filter((agent) => agent.orgId === orgId)),
  );
  const labels = useIssueLabelStore((state) => state.items);
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));

  const [name, setName] = useState(creating ? '' : (board?.name ?? ''));
  const [description, setDescription] = useState(board?.description ?? '');
  const [color, setColor] = useState<string | null>(board?.color || null);
  const [icon, setIcon] = useState(board?.icon || DEFAULT_BOARD_ICON);
  const [departmentId, setDepartmentId] = useState(board?.departmentId ?? '');
  const [maxConcurrentRuns, setMaxConcurrentRuns] = useState(limitText(board?.maxConcurrentRuns));
  const [saving, setSaving] = useState(false);
  const [transferring, setTransferring] = useState<'export' | 'preset' | null>(null);

  if (!board) {
    return null;
  }
  const departments = departmentsQuery.data?.items ?? [];
  const unitOptions = departments.map((department) => ({
    id: department.id,
    name: department.name,
    departmentKind: department.kind,
    leadName: department.lead?.displayName ?? null,
  }));
  const selectedDepartment = unitOptions.find((entry) => entry.id === departmentId) ?? null;
  const unitGroups = actorPickerGroups([], unitOptions);
  const parsedConcurrentRuns = parseOptionalLimit(maxConcurrentRuns);
  const concurrentRunsInvalid = parsedConcurrentRuns === undefined;
  const canSave = name.trim().length > 0 && !saving && !concurrentRunsInvalid;
  const submitLabel = creating ? 'Create board' : 'Save board';
  const busyLabel = creating ? 'Creating...' : 'Saving...';

  const save = async (): Promise<void> => {
    if (!canSave) {
      return;
    }
    const body: UpdateIssueBoardBody = {
      name: name.trim(),
      description: description.trim(),
      color: color ?? '',
      icon,
      departmentId: departmentId === '' ? null : departmentId,
      maxConcurrentRuns: parsedConcurrentRuns ?? null,
    };
    setSaving(true);
    const ok = await updateIssueBoardRecord(orgId, boardId, body);
    setSaving(false);
    if (ok) {
      onResolve?.(creating ? 'created' : 'saved');
    }
  };

  const exportBoard = async (): Promise<void> => {
    setTransferring('export');
    try {
      const document = await exportIssueBoardDocument(orgId, board.id);
      const slug = board.name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      downloadJson(`${slug || 'board'}.board.json`, document);
      toast.add({ title: 'Board exported', description: board.name });
    } catch (error) {
      toast.add({
        title: 'Board export failed',
        description: errorMessage(error),
        type: 'error',
      });
    } finally {
      setTransferring(null);
    }
  };

  const saveBoardPreset = async (): Promise<void> => {
    setTransferring('preset');
    try {
      const document = await exportIssueBoardDocument(orgId, board.id);
      await openSavePresetDialog({
        orgId,
        kind: 'board',
        body: document.board,
        name: board.name,
        description: board.description,
      });
    } catch (error) {
      toast.add({
        title: 'Board preset failed',
        description: errorMessage(error),
        type: 'error',
      });
    } finally {
      setTransferring(null);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <FieldGroup>
          <div className="space-y-2">
            <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,12rem)] gap-2">
              <span aria-hidden="true" />
              <FieldLabel htmlFor="board-name">Name</FieldLabel>
              <FieldLabel>Owning unit</FieldLabel>
              <IconPicker
                variant="compact"
                value={icon}
                onChange={(next) => setIcon(next ?? DEFAULT_BOARD_ICON)}
                suggestions={BOARD_ICON_SUGGESTIONS}
                color={color}
                testIdPrefix="board-settings-icon"
              />
              <Input
                id="board-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-required="true"
                placeholder={creating ? 'e.g. Product roadmap' : undefined}
                data-testid="board-settings-name"
                autoFocus
              />
              <ActorPicker
                groups={unitGroups}
                unitValue={selectedDepartment}
                placeholder="No unit"
                searchPlaceholder="Search units"
                emptyText="No units yet — create one in Settings → Structure"
                testId="board-settings-unit"
                clear={{
                  label: 'No unit',
                  checked: departmentId === '',
                  onClear: () => setDepartmentId(''),
                }}
                onSelect={(entry: ActorPickerEntry) => {
                  if (entry.kind === 'unit') {
                    setDepartmentId(entry.id);
                  }
                }}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              Escalations for this board&apos;s issues start at this unit&apos;s lead, then move up
              its chain. Without a unit, rules use the assignee&apos;s primary unit.
            </p>
          </div>
          <Field>
            <FieldLabel htmlFor="board-description">Description</FieldLabel>
            <Textarea
              id="board-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              placeholder="What is this board for?"
            />
          </Field>
        </FieldGroup>
        <Field>
          <FieldLabel>Color</FieldLabel>
          <ColorPicker
            size="lg"
            value={color}
            onChange={setColor}
            allowDefault
            allowCustom
            testIdPrefix="board-settings-color"
          />
        </Field>
        <Field data-invalid={concurrentRunsInvalid || undefined}>
          <FieldLabel htmlFor="board-max-concurrent-runs">Concurrent runs</FieldLabel>
          <Input
            id="board-max-concurrent-runs"
            inputMode="numeric"
            placeholder="Unlimited"
            className="max-w-40"
            aria-invalid={concurrentRunsInvalid || undefined}
            data-testid="board-settings-max-concurrent-runs"
            value={maxConcurrentRuns}
            onChange={(event) => setMaxConcurrentRuns(event.target.value)}
          />
          <p className="text-muted-foreground text-xs">
            Applies to runs started on cards on this board. Blank means unlimited.
          </p>
          {concurrentRunsInvalid ? (
            <FieldError>Enter a whole number of 1 or more</FieldError>
          ) : null}
        </Field>
        <div className="space-y-2 border-t pt-4">
          <h4 className="flex items-center gap-2 font-medium text-sm">
            <TagIcon className="size-4 text-muted-foreground" />
            Labels
          </h4>
          <p className="text-muted-foreground text-xs">
            Shared with the whole organization: issue labels and rule conditions.
          </p>
          <LabelsManager orgId={orgId} />
        </div>
        <div className="space-y-2 border-t pt-4">
          <h4 className="flex items-center gap-2 font-medium text-sm">
            <Columns3Icon className="size-4 text-muted-foreground" />
            Statuses
          </h4>
          <p className="text-muted-foreground text-xs">
            Columns of this board. Exactly one status is the entry point for new issues. Deleting a
            status with live issues asks where to move them. Concurrent runs caps how many runs
            started on cards in a column run at once; blank means unlimited.
          </p>
          {board.statuses.length > 0 ? (
            <BoardStatusesEditor orgId={orgId} boardId={board.id} statuses={board.statuses} />
          ) : null}
        </div>
        <div className="space-y-2 border-t pt-4">
          <h4 className="flex items-center gap-2 font-medium text-sm">
            <WorkflowIcon className="size-4 text-muted-foreground" />
            Automation rules
          </h4>
          <BoardRulesEditor
            orgId={orgId}
            boardId={board.id}
            rules={board.rules}
            statuses={board.statuses}
            agents={agents}
            labels={labels}
          />
        </div>
        {creating ? null : (
          <BoardDangerZone orgId={orgId} board={board} onArchived={() => onResolve?.('archived')} />
        )}
      </div>
      <DialogFooter className="flex-wrap">
        {creating ? null : (
          <Button
            variant="ghost"
            className="mr-auto text-destructive hover:text-destructive"
            data-testid="board-delete"
            onClick={() => {
              void alert
                .confirm({
                  title: `Delete board "${board.name}"?`,
                  description: 'The board and all of its issues will be permanently deleted.',
                  confirmText: 'Delete board',
                  variant: 'destructive',
                })
                .then(async (confirmed) => {
                  if (!confirmed) {
                    return;
                  }
                  try {
                    await deleteIssueBoardCascade(orgId, board.id);
                    onResolve?.('removed');
                  } catch (error) {
                    toast.add({
                      title: 'Delete failed',
                      description: errorMessage(error),
                      type: 'error',
                    });
                  }
                });
            }}
          >
            Delete
          </Button>
        )}
        <Button
          variant="outline"
          data-testid="board-save-as-preset"
          onClick={() => {
            void openComposeTeamPresetDialog(
              orgId,
              composePrefillFromBoard({
                name: board.name,
                description: board.description,
                statuses: board.statuses,
                rules: board.rules,
                actors: actorsQuery.data?.items ?? [],
              }),
            );
          }}
        >
          Team preset
        </Button>
        <Button
          variant="outline"
          disabled={transferring !== null}
          data-testid="board-save-board-preset"
          onClick={() => {
            void saveBoardPreset();
          }}
        >
          {transferring === 'preset' ? 'Saving…' : 'Board preset'}
        </Button>
        <Button
          variant="outline"
          disabled={transferring !== null}
          data-testid="board-export"
          onClick={() => {
            void exportBoard();
          }}
        >
          {transferring === 'export' ? 'Exporting…' : 'Export'}
        </Button>
        <Button variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button disabled={!canSave} onClick={() => void save()} data-testid="board-settings-save">
          {saving ? busyLabel : submitLabel}
        </Button>
      </DialogFooter>
    </div>
  );
}
