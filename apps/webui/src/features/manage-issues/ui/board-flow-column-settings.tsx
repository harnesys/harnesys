import type { BoardFlowNode, BoardStatus, StatusCategory } from '@harnesys/contracts';
import { ArrowLeftIcon, ArrowRightIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { limitText, parseOptionalLimit } from '@/shared/lib/limit-input';
import { Button } from '@/shared/ui/button';
import { ColorPicker } from '@/shared/ui/color-picker';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/toast';
import { STATUS_CATEGORY_OPTIONS, sortedStatuses } from '../model/board-columns';
import { parseColumnRunCap } from '../model/board-run-cap';
import type { RuleEditorContext } from './board-flow-panel-bits';
import { BoardStatusMoveDialog } from './board-status-move-dialog';

export function ColumnSettings({
  node,
  status,
  context,
  cardCounts,
}: {
  node: BoardFlowNode;
  status: BoardStatus | undefined;
  context: RuleEditorContext;
  cardCounts: Record<string, number>;
}) {
  const ordered = sortedStatuses(context.statuses);
  const index = ordered.findIndex((entry) => entry.key === node.statusKey);
  const entryCount = context.statuses.filter((entry) => entry.isEntry).length;
  const [label, setLabel] = useState(status?.label ?? node.label);
  const [runs, setRuns] = useState(limitText(status?.maxConcurrentRuns));
  const [runCap, setRunCap] = useState(limitText(status?.maxRunsPerStatus));
  const [removing, setRemoving] = useState(false);
  const [movingStatus, setMovingStatus] = useState<{ key: string; count: number } | null>(null);
  useEffect(() => {
    setLabel(status?.label ?? node.label);
  }, [status?.label, node.label]);
  useEffect(() => {
    setRuns(limitText(status?.maxConcurrentRuns));
  }, [status?.maxConcurrentRuns]);
  useEffect(() => {
    setRunCap(limitText(status?.maxRunsPerStatus));
  }, [status?.maxRunsPerStatus]);
  const saveLabel = (): void => {
    if (status === undefined) {
      return;
    }
    const next = label.trim();
    if (next === '') {
      setLabel(status.label);
      return;
    }
    if (next === status.label) {
      setLabel(next);
      return;
    }
    setLabel(next);
    void context.statusEditor.patchStatus(status, { label: next }).then((ok) => {
      if (!ok) {
        setLabel(status.label);
      }
    });
  };
  const saveRuns = (): void => {
    if (status === undefined) {
      return;
    }
    const next = parseOptionalLimit(runs);
    if (next === undefined) {
      setRuns(limitText(status.maxConcurrentRuns));
      toast.add({
        title: 'Invalid concurrent runs',
        description: 'Enter a whole number of 1 or more, or leave the field blank.',
        type: 'error',
      });
      return;
    }
    setRuns(limitText(next));
    if (next === (status.maxConcurrentRuns ?? null)) {
      return;
    }
    void context.statusEditor.patchStatus(status, { maxConcurrentRuns: next }).then((ok) => {
      if (!ok) {
        setRuns(limitText(status.maxConcurrentRuns));
      }
    });
  };
  const saveRunCap = (): void => {
    if (status === undefined) {
      return;
    }
    const parsed = parseColumnRunCap(runCap);
    if (!parsed.ok) {
      setRunCap(limitText(status.maxRunsPerStatus));
      toast.add({
        title: 'Invalid run cap',
        description: 'Enter a whole number of 1 or more, or leave the field blank.',
        type: 'error',
      });
      return;
    }
    const next = parsed.value;
    setRunCap(limitText(next));
    if (next === (status.maxRunsPerStatus ?? null)) {
      return;
    }
    void context.statusEditor.patchStatus(status, { maxRunsPerStatus: next }).then((ok) => {
      if (!ok) {
        setRunCap(limitText(status.maxRunsPerStatus));
      }
    });
  };
  const toggleEntry = (checked: boolean): void => {
    if (status === undefined) {
      return;
    }
    if (!checked && status.isEntry && entryCount <= 1) {
      toast.add({
        title: 'An entry column is required',
        description: 'Turn on Entry for another column first, then you can change this one.',
        type: 'warning',
      });
      return;
    }
    void context.statusEditor.patchStatus(status, { isEntry: checked });
  };
  const remove = async (): Promise<void> => {
    if (status === undefined || ordered.length <= 1) {
      return;
    }
    setRemoving(true);
    const result = await context.statusEditor.removeStatus(status);
    setRemoving(false);
    if (result.kind === 'removed') {
      context.onSelect(null);
      return;
    }
    if (result.kind === 'conflict') {
      setMovingStatus({
        key: result.conflict.statusKey || status.key,
        count: result.conflict.count ?? cardCounts[status.key] ?? 0,
      });
    }
  };
  const moveIssuesAndRemove = async (targetKey: string): Promise<void> => {
    const current = movingStatus;
    if (current === null || current.key === targetKey) {
      setMovingStatus(null);
      return;
    }
    const moved = await context.statusEditor.moveIssuesAndRemove(current.key, targetKey);
    if (moved) {
      setMovingStatus(null);
      context.onSelect(null);
    }
  };
  const entry = status?.isEntry ?? node.entry;
  const category = status?.category ?? node.category;
  const cardCount = cardCounts[node.statusKey] ?? 0;
  return (
    <div
      className="flex flex-col gap-2"
      data-testid={`board-flow-column-settings-${node.statusKey}`}
    >
      <div className="flex items-center gap-1.5">
        {status === undefined ? (
          <span
            aria-hidden="true"
            className="size-3 shrink-0 rounded-full bg-muted-foreground/40"
          />
        ) : (
          <ColorPicker
            variant="popover"
            size="sm"
            value={status.color ?? null}
            allowCustom
            ariaLabel={`${status.label} color`}
            onChange={(color) => {
              if (color !== null) {
                void context.statusEditor.patchStatus(status, { color });
              }
            }}
            testIdPrefix={`board-flow-column-color-${node.statusKey}`}
          />
        )}
        <Input
          aria-label="Column name"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={saveLabel}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur();
            }
            if (event.key === 'Escape') {
              setLabel(status?.label ?? node.label);
              event.currentTarget.blur();
            }
          }}
          disabled={status === undefined}
          className="h-7 min-w-0 flex-1 font-medium text-xs"
          data-testid={`board-flow-column-label-${node.statusKey}`}
        />
      </div>
      <span className="font-mono text-[10px] text-muted-foreground">{node.statusKey}</span>
      <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium text-[11px] text-foreground">Category</div>
            <div className="text-[10px] text-muted-foreground leading-snug">
              Started columns run agents and settle along edges.
            </div>
          </div>
          <Select
            items={STATUS_CATEGORY_OPTIONS}
            value={category}
            onValueChange={(value) => {
              if (status !== undefined) {
                void context.statusEditor.patchStatus(status, {
                  category: String(value) as StatusCategory,
                });
              }
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-24 shrink-0 text-xs"
              disabled={status === undefined}
              data-testid={`board-flow-column-category-${node.statusKey}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_CATEGORY_OPTIONS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium text-[11px] text-foreground">Entry column</div>
            <div className="text-[10px] text-muted-foreground leading-snug">
              New issues are created here. Only one column can be entry.
            </div>
          </div>
          <Switch
            size="sm"
            checked={entry}
            disabled={status === undefined}
            aria-label={`${node.label} entry column`}
            data-testid={`board-flow-column-entry-${node.statusKey}`}
            onCheckedChange={toggleEntry}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium text-[11px] text-foreground">Concurrent runs</div>
            <div className="text-[10px] text-muted-foreground leading-snug">
              Cap concurrent runs on cards here. Blank uses board and org limits.
            </div>
          </div>
          <Input
            inputMode="numeric"
            placeholder="Any"
            aria-label={`${node.label} concurrent runs`}
            value={runs}
            onChange={(event) => setRuns(event.target.value)}
            onBlur={saveRuns}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
            disabled={status === undefined}
            className="h-7 w-16 shrink-0 text-xs"
            data-testid={`board-flow-column-max-concurrent-${node.statusKey}`}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium text-[11px] text-foreground">Run cap</div>
            <div className="text-[10px] text-muted-foreground leading-snug">
              Stop automatic dispatch after this many terminal runs in this column. Blank uses the
              board default.
            </div>
          </div>
          <Input
            inputMode="numeric"
            placeholder="Board default"
            aria-label={`${node.label} run cap`}
            value={runCap}
            onChange={(event) => setRunCap(event.target.value)}
            onBlur={saveRunCap}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
            disabled={status === undefined}
            className="h-7 w-16 shrink-0 text-xs"
            data-testid={`board-flow-column-max-runs-per-status-${node.statusKey}`}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium text-[11px] text-foreground">Board order</div>
            <div className="text-[10px] text-muted-foreground leading-snug">
              {index === -1 ? 'Not on the board' : `${index + 1} of ${ordered.length}`} in Board and
              List views; canvas positions stay independent.
            </div>
          </div>
          <div className="flex shrink-0 items-center">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              title="Move earlier in Board and List views"
              aria-label="Move column earlier"
              className="size-7"
              disabled={status === undefined || index <= 0}
              data-testid={`board-flow-column-move-earlier-${node.statusKey}`}
              onClick={() => {
                if (status !== undefined) {
                  context.statusEditor.moveStatus(ordered, status, -1);
                }
              }}
            >
              <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              title="Move later in Board and List views"
              aria-label="Move column later"
              className="size-7"
              disabled={status === undefined || index === -1 || index >= ordered.length - 1}
              data-testid={`board-flow-column-move-later-${node.statusKey}`}
              onClick={() => {
                if (status !== undefined) {
                  context.statusEditor.moveStatus(ordered, status, 1);
                }
              }}
            >
              <ArrowRightIcon aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-t pt-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="h-7 gap-1 px-1.5 text-[10px]"
            disabled={status === undefined || ordered.length <= 1 || removing}
            title={
              ordered.length <= 1
                ? 'A board needs at least one column'
                : 'Delete this column. Cards in it are moved first.'
            }
            data-testid={`board-flow-column-delete-${node.statusKey}`}
            onClick={() => {
              void remove();
            }}
          >
            <Trash2Icon aria-hidden="true" />
            {removing ? 'Deleting…' : 'Delete column'}
          </Button>
          <span className="text-[10px] text-muted-foreground">
            {cardCount} card{cardCount === 1 ? '' : 's'} here
          </span>
        </div>
      </div>
      {movingStatus === null ? null : (
        <BoardStatusMoveDialog
          count={movingStatus.count}
          statusKey={movingStatus.key}
          statuses={ordered}
          onMove={(targetKey) => {
            void moveIssuesAndRemove(targetKey);
          }}
          onCancel={() => setMovingStatus(null)}
        />
      )}
    </div>
  );
}
