import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CircleStopIcon,
  PencilIcon,
  SquareTerminalIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { TerminalSessionRecord } from '@/shared/api/terminals';
import { setEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { RowActivityTrailing } from '../model/row-status';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';

function TerminalTitleInput({
  initialValue,
  onFinish,
}: {
  initialValue: string;
  onFinish: (title: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      onFinish(value);
    } else if (event.key === 'Escape') {
      onFinish('');
    }
  };
  return (
    <input
      ref={inputRef}
      type="text"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={() => onFinish(value)}
      className="mt-0.5 min-w-0 flex-1 rounded bg-transparent px-1 text-sm outline-none ring-1 ring-sidebar-ring/40"
      data-testid="terminal-rename-input"
    />
  );
}

export function TerminalRow({
  session,
  selected,
  archived = false,
  onSelect,
  onStop,
  onDelete,
  onRename,
  onToggleArchive,
}: {
  session: TerminalSessionRecord;
  selected: boolean;
  archived?: boolean;
  onSelect: () => void;
  onStop: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
  onToggleArchive: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const finishRename = (title: string) => {
    setEditing(false);
    const trimmed = title.trim();
    if (trimmed !== '' && trimmed !== session.title) {
      onRename(trimmed);
    }
  };
  if (editing) {
    return (
      <div
        className="flex items-start gap-2.5 rounded-md px-2 py-1.5"
        data-testid={`terminal-${session.id}`}
      >
        <span className="inline-flex size-7 shrink-0 items-center justify-center">
          <SquareTerminalIcon className="size-4 text-muted-foreground" />
        </span>
        <TerminalTitleInput initialValue={session.title} onFinish={finishRename} />
      </div>
    );
  }
  return (
    <SidebarCardRow
      testId={`terminal-${session.id}`}
      selected={selected}
      archived={archived}
      leading={
        <span className="inline-flex size-7 shrink-0 items-center justify-center">
          <SquareTerminalIcon className="size-4 text-muted-foreground" />
        </span>
      }
      title={session.title}
      tags={
        <>
          {session.origin !== 'user' ? (
            <span
              className="shrink-0 rounded bg-muted px-1 py-px text-[9px] text-muted-foreground uppercase tracking-wide"
              data-testid={`terminal-origin-${session.id}`}
            >
              {session.origin}
            </span>
          ) : null}
          {session.hostId !== undefined || session.target?.startsWith('ssh:') ? (
            <span
              className="shrink-0 rounded bg-muted px-1 py-px text-[9px] text-muted-foreground uppercase tracking-wide"
              data-testid={`terminal-target-${session.id}`}
            >
              ssh
            </span>
          ) : null}
        </>
      }
      meta={session.cwd}
      metaRight={
        session.exited ? (
          <span className="shrink-0 font-medium text-[11px] text-muted-foreground">Exited</span>
        ) : (
          <RowActivityTrailing activity="running" />
        )
      }
      actionsCount={session.exited ? 3 : 4}
      actions={
        <>
          <SidebarCardAction
            label={archived ? 'Restore terminal' : 'Archive terminal'}
            icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            data-testid={
              archived ? `terminal-restore-${session.id}` : `terminal-archive-${session.id}`
            }
            onClick={(event) => {
              event.stopPropagation();
              onToggleArchive();
            }}
          />
          <SidebarCardAction
            label="Rename terminal"
            icon={<PencilIcon />}
            data-testid={`terminal-rename-${session.id}`}
            onClick={(event) => {
              event.stopPropagation();
              setEditing(true);
            }}
          />
          {!session.exited ? (
            <SidebarCardAction
              label="Stop session"
              icon={<CircleStopIcon />}
              data-testid={`terminal-stop-${session.id}`}
              onClick={(event) => {
                event.stopPropagation();
                onStop();
              }}
            />
          ) : null}
          <SidebarCardAction
            label="Kill terminal"
            icon={<Trash2Icon />}
            destructive
            data-testid={`terminal-kill-${session.id}`}
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
          />
        </>
      }
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'copy';
        setEntityRefDrag(event.dataTransfer, {
          kind: 'terminal',
          id: session.id,
          name: session.name ?? session.title,
        });
      }}
      onClick={onSelect}
      onDoubleClick={() => setEditing(true)}
    />
  );
}
