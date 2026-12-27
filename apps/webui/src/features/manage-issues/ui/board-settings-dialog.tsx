import type { UpdateIssueBoardBody } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { TagIcon, WorkflowIcon } from 'lucide-react';
import { useState } from 'react';
import { ActorPicker, type ActorPickerEntry, actorPickerGroups } from '@/entities/actor';
import { useIssueBoardStore } from '@/entities/issue';
import { openSavePresetDialog } from '@/features/preset-marketplace';
import { exportIssueBoardDocument, orgDepartmentsQuery } from '@/shared/api';
import { downloadJson } from '@/shared/lib/download-json';
import { limitText, parseOptionalLimit } from '@/shared/lib/limit-input';
import { alert, type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { ColorPicker } from '@/shared/ui/color-picker';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { IconPicker } from '@/shared/ui/icon-picker';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { BOARD_ICON_SUGGESTIONS, DEFAULT_BOARD_ICON } from '../model/board-icons';
import { parseBoardRunCap } from '../model/board-run-cap';
import { deleteIssueBoardCascade, updateIssueBoardRecord } from '../model/boards';
import { errorMessage } from '../model/issue-errors';
import { useIssueViewStore } from '../model/issue-view.store';
import { BoardDangerZone } from './board-danger-zone';
import { BoardSettingsFooter } from './board-settings-footer';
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
    className: 'w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] sm:w-full sm:max-w-xl',
  });
}

export function openBoardCreateSettingsDialog(orgId: string, boardId: string) {
  return dialog.open(BoardSettingsDialog, {
    title: 'New board',
    description:
      'Name the board and choose its color, unit and visibility. Columns and automation are set up in Automation flow.',
    data: { orgId, boardId, mode: 'create' },
    layoutKey: 'board-create',
    className: 'w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] sm:w-full sm:max-w-lg',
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
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));

  const [name, setName] = useState(creating ? '' : (board?.name ?? ''));
  const [description, setDescription] = useState(board?.description ?? '');
  const [color, setColor] = useState<string | null>(board?.color || null);
  const [icon, setIcon] = useState(board?.icon || DEFAULT_BOARD_ICON);
  const [departmentId, setDepartmentId] = useState(board?.departmentId ?? '');
  const [maxConcurrentRuns, setMaxConcurrentRuns] = useState(limitText(board?.maxConcurrentRuns));
  const [maxRunsPerStatus, setMaxRunsPerStatus] = useState(
    limitText(board?.maxRunsPerStatus ?? 10),
  );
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
  const parsedMaxRuns = parseBoardRunCap(maxRunsPerStatus);
  const maxRunsInvalid = !parsedMaxRuns.ok;
  const canSave = name.trim().length > 0 && !saving && !concurrentRunsInvalid && !maxRunsInvalid;
  const submitLabel = creating ? 'Create board' : 'Save board';
  const busyLabel = creating ? 'Creating...' : 'Saving...';

  const save = async (): Promise<void> => {
    if (!canSave || !parsedMaxRuns.ok) {
      return;
    }
    const body: UpdateIssueBoardBody = {
      name: name.trim(),
      description: description.trim(),
      color: color ?? '',
      icon,
      departmentId: departmentId === '' ? null : departmentId,
      maxRunsPerStatus: parsedMaxRuns.value,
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

  const deleteBoard = (): void => {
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
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0 sm:pr-1">
        <FieldGroup>
          <div className="space-y-2">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,12rem)] sm:gap-2">
              <span aria-hidden="true" className="hidden sm:block" />
              <FieldLabel htmlFor="board-name" className="hidden sm:block">
                Name
              </FieldLabel>
              <FieldLabel className="hidden sm:block">Owning unit</FieldLabel>
              <IconPicker
                variant="compact"
                value={icon}
                onChange={(next) => setIcon(next ?? DEFAULT_BOARD_ICON)}
                suggestions={BOARD_ICON_SUGGESTIONS}
                color={color}
                testIdPrefix="board-settings-icon"
              />
              <div className="min-w-0 space-y-1.5 sm:contents">
                <FieldLabel htmlFor="board-name" className="sm:hidden">
                  Name
                </FieldLabel>
                <Input
                  id="board-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-required="true"
                  placeholder={creating ? 'e.g. Product roadmap' : undefined}
                  data-testid="board-settings-name"
                  autoFocus
                />
              </div>
              <div className="col-span-2 min-w-0 space-y-1.5 sm:contents">
                <FieldLabel className="sm:hidden">Owning unit</FieldLabel>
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field className="min-w-0" data-invalid={concurrentRunsInvalid || undefined}>
            <FieldLabel htmlFor="board-max-concurrent-runs">Concurrent runs</FieldLabel>
            <Input
              id="board-max-concurrent-runs"
              inputMode="numeric"
              placeholder="Unlimited"
              className="w-full"
              aria-invalid={concurrentRunsInvalid || undefined}
              data-testid="board-settings-max-concurrent-runs"
              value={maxConcurrentRuns}
              onChange={(event) => setMaxConcurrentRuns(event.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              Applies to runs started on cards on this board. Blank means unlimited. Per-column
              limits and automation live in Automation flow.
            </p>
            {concurrentRunsInvalid ? (
              <FieldError>Enter a whole number of 1 or more</FieldError>
            ) : null}
          </Field>
          <Field className="min-w-0" data-invalid={maxRunsInvalid || undefined}>
            <FieldLabel htmlFor="board-max-runs-per-status">Column run cap</FieldLabel>
            <Input
              id="board-max-runs-per-status"
              inputMode="numeric"
              placeholder="10"
              className="w-full"
              aria-invalid={maxRunsInvalid || undefined}
              data-testid="board-settings-max-runs-per-status"
              value={maxRunsPerStatus}
              onChange={(event) => setMaxRunsPerStatus(event.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              Terminal runs allowed in a column for all agents before automatic dispatch stops
              (default 10). Columns can override it in Automation flow.
            </p>
            {maxRunsInvalid ? <FieldError>Enter a whole number of 1 or more</FieldError> : null}
          </Field>
        </div>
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
        {creating ? null : (
          <div className="space-y-2 border-t pt-4">
            <h4 className="flex items-center gap-2 font-medium text-sm">
              <WorkflowIcon className="size-4 text-muted-foreground" />
              Columns and automation
            </h4>
            <p className="text-muted-foreground text-xs">
              Create and edit columns, set the entry column, per-column run limits, settle edges and
              automation rules on the Automation flow canvas.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              data-testid="board-settings-open-flow"
              onClick={() => {
                useIssueViewStore.getState().patch(board.id, { mode: 'flow' });
                onResolve?.();
              }}
            >
              <WorkflowIcon aria-hidden="true" className="size-3.5" />
              Open Automation flow
            </Button>
          </div>
        )}
        {creating ? null : (
          <BoardDangerZone orgId={orgId} board={board} onArchived={() => onResolve?.('archived')} />
        )}
      </div>
      <BoardSettingsFooter
        creating={creating}
        transferring={transferring}
        canSave={canSave}
        saving={saving}
        submitLabel={submitLabel}
        busyLabel={busyLabel}
        onDelete={deleteBoard}
        onBoardPreset={() => {
          void saveBoardPreset();
        }}
        onExport={() => {
          void exportBoard();
        }}
        onCancel={() => onResolve?.()}
        onSave={() => {
          void save();
        }}
      />
    </div>
  );
}
