import {
  BOARD_TEMPLATES,
  type BoardPresetBody,
  type BoardPresetDetail,
  type BoardTemplateKey,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightIcon, UploadIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { openBoardImportDialog } from '@/features/preset-marketplace';
import { presetDetailsQuery } from '@/shared/api';
import { useStudioNavigation } from '@/shared/config/navigation';
import { softTint } from '@/shared/lib/color';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';
import { resolveBoardIcon } from '../model/board-icons';
import { boardTransferWorkflows, parseBoardTransferFile } from '../model/board-transfer';

const TEMPLATE_KEYS = Object.keys(BOARD_TEMPLATES) as BoardTemplateKey[];

export type BoardPresetResult = BoardTemplateKey;

export function openBoardPresetDialog(orgId: string) {
  return dialog.open<BoardPresetResult, { orgId: string }>(BoardPresetDialog, {
    title: 'New board',
    description: 'Pick a starting workflow or import an exported board.',
    data: { orgId },
    layoutKey: 'board-preset',
    className: 'sm:max-w-xl',
  });
}

export function BoardPresetDialog({
  onResolve,
  data,
}: DialogComponentProps<BoardPresetResult, { orgId: string }>) {
  const orgId = data?.orgId ?? '';
  const { openBoard } = useStudioNavigation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const boardPresetsQuery = useQuery(presetDetailsQuery({ kind: 'board' }));
  const boardPresets = (boardPresetsQuery.data ?? []).filter(
    (preset): preset is BoardPresetDetail => preset.kind === 'board',
  );

  const importFile = async (file: File): Promise<void> => {
    setImporting(true);
    let document: ReturnType<typeof parseBoardTransferFile>;
    try {
      document = parseBoardTransferFile(await file.text());
    } catch (error) {
      toast.add({
        title: 'Board import failed',
        description: error instanceof Error ? error.message : 'Invalid board file',
        type: 'error',
      });
      setImporting(false);
      return;
    }
    setImporting(false);
    await startImport(
      document.board,
      file.name,
      boardTransferWorkflows(document),
    );
  };

  const startImport = async (
    board: BoardPresetBody,
    sourceLabel: string,
    workflows: ReturnType<typeof boardTransferWorkflows> = [],
  ): Promise<void> => {
    onResolve?.();
    const created = await openBoardImportDialog(orgId, board, {
      sourceLabel,
      ...(workflows.length > 0 ? { workflows } : {}),
    });
    if (created) {
      openBoard(created.id);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="grid grid-cols-2 gap-2.5">
        {TEMPLATE_KEYS.map((key) => (
          <PresetCard key={key} templateKey={key} onPick={() => onResolve?.(key)} />
        ))}
      </div>
      {boardPresets.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Board presets
          </p>
          <div className="flex flex-col gap-1.5">
            {boardPresets.map((preset) => (
              <SavedBoardPresetRow
                key={preset.id}
                preset={preset}
                onPick={() => {
                  void startImport(preset.body, `Preset ${preset.name}`);
                }}
              />
            ))}
          </div>
        </div>
      ) : null}
      <button
        type="button"
        disabled={importing}
        data-testid="board-import-file"
        className="group flex items-center gap-2.5 rounded-xl border border-dashed bg-popover/60 px-3.5 py-2.5 text-left outline-none transition-colors hover:border-foreground/20 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
        onClick={() => fileInputRef.current?.click()}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <UploadIcon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-sm">
            {importing ? 'Reading board…' : 'Import board from JSON'}
          </span>
          <span className="block text-muted-foreground text-xs">
            Columns and rules, with remapping for agents, labels and units.
          </span>
        </span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        data-testid="board-import-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) {
            void importFile(file);
          }
        }}
      />
    </div>
  );
}

function PresetCard({
  templateKey,
  onPick,
}: {
  templateKey: BoardTemplateKey;
  onPick: () => void;
}) {
  const card = BOARD_TEMPLATES[templateKey];
  const Icon = resolveBoardIcon(card.icon);
  const color = card.color ?? FALLBACK_BOARD_COLOR;
  return (
    <button
      type="button"
      className="group flex flex-col gap-2.5 rounded-xl border bg-popover p-3.5 text-left outline-none transition-all hover:border-foreground/20 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring/50"
      data-testid={`board-template-${templateKey}`}
      onClick={onPick}
    >
      <span className="flex items-center gap-2.5">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: softTint(color), color }}
        >
          <Icon className="size-4.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-sm">{card.name}</span>
          <span className="block text-[11px] text-muted-foreground">
            {card.statuses.length} columns
          </span>
        </span>
        <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <span className="text-muted-foreground text-xs">{card.description}</span>
      <span className="mt-auto flex flex-wrap gap-1">
        {card.statuses.map((status) => (
          <span
            key={status.key}
            className="flex items-center gap-1 rounded border px-1.5 py-0 text-[10px] text-muted-foreground"
          >
            <span className="size-1.5 rounded-full" style={{ backgroundColor: status.color }} />
            {status.label}
          </span>
        ))}
      </span>
    </button>
  );
}

const FALLBACK_BOARD_COLOR = '#64748b';

function SavedBoardPresetRow({
  preset,
  onPick,
}: {
  preset: BoardPresetDetail;
  onPick: () => void;
}) {
  const Icon = resolveBoardIcon(preset.body.icon ?? 'square-kanban');
  return (
    <button
      type="button"
      className="group flex items-center gap-2.5 rounded-lg border bg-popover/60 px-3 py-2 text-left outline-none transition-colors hover:border-foreground/20 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring/50"
      data-testid={`board-preset-${preset.id}`}
      onClick={onPick}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-xs">{preset.name}</span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {preset.body.statuses.length} columns · {preset.body.rules.length} rules
          {preset.description ? ` · ${preset.description}` : ''}
        </span>
      </span>
      <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  );
}
