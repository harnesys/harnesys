import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  GitBranchIcon,
  Loader2Icon,
  TagIcon,
} from 'lucide-react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import type { RefTreeNode } from '../model/branch-tree';
import { type BranchRef, refLabel } from '../model/branch-tree';

export interface BranchTreeSections {
  recent: BranchRef[];
  local: RefTreeNode<BranchRef>[];
  remotes: { remote: string; tree: RefTreeNode<BranchRef>[] }[];
  tags: RefTreeNode<BranchRef>[];
}

interface BranchMenuTreeProps {
  sections: BranchTreeSections;
  query: string;
  collapsedSections: ReadonlySet<string>;
  collapsedFolders: ReadonlySet<string>;
  onToggleSection: (key: string) => void;
  onToggleFolder: (key: string) => void;
  selectedRowKey: string | null;
  pendingRefKey: string | null;
  onPrimaryAction: (ref: BranchRef, rowKey: string, anchor: DOMRect) => void;
  onOpenSubmenu: (ref: BranchRef, rowKey: string, anchor: DOMRect) => void;
}

const SECTION_LABELS: Record<keyof BranchTreeSections, string> = {
  recent: 'Recent',
  local: 'Local',
  remotes: 'Remote',
  tags: 'Tags',
};

export function BranchMenuTree({
  sections,
  query,
  collapsedSections,
  collapsedFolders,
  onToggleSection,
  onToggleFolder,
  selectedRowKey,
  pendingRefKey,
  onPrimaryAction,
  onOpenSubmenu,
}: BranchMenuTreeProps) {
  const forceOpen = query.trim().length > 0;
  const renderSection = (key: keyof BranchTreeSections, content: ReactNode, hasItems: boolean) => {
    if (!hasItems) {
      return null;
    }
    const collapsed = !forceOpen && collapsedSections.has(key);
    return (
      <section key={key} className="flex flex-col">
        <button
          type="button"
          data-git-menu-item="true"
          onClick={() => onToggleSection(key)}
          aria-expanded={!collapsed}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-left font-medium text-[12px] text-muted-foreground outline-none transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:bg-muted/60"
        >
          {collapsed ? (
            <ChevronRightIcon className="size-3 shrink-0" />
          ) : (
            <ChevronDownIcon className="size-3 shrink-0" />
          )}
          {SECTION_LABELS[key]}
        </button>
        {collapsed ? null : <div className="flex flex-col gap-0.5">{content}</div>}
      </section>
    );
  };
  const renderNodes = (nodes: RefTreeNode<BranchRef>[], depth: number): ReactNode => {
    return nodes.map((node) => {
      if (node.kind === 'folder') {
        const folderOpen = forceOpen || !collapsedFolders.has(node.id);
        return (
          <div key={node.id} className="flex flex-col gap-0.5">
            <button
              type="button"
              data-git-menu-item="true"
              onClick={() => onToggleFolder(node.id)}
              aria-expanded={folderOpen}
              className="flex min-h-7 items-center gap-1 rounded-md py-1 pr-2 text-left text-[13px] outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/60"
              style={{ paddingLeft: 8 + depth * 14 }}
            >
              {folderOpen ? (
                <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              {folderOpen ? (
                <FolderOpenIcon className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate">{node.name}</span>
            </button>
            {folderOpen ? renderNodes(node.children, depth + 1) : null}
          </div>
        );
      }
      return (
        <RefLeafRow
          key={node.id}
          refValue={node.value}
          displayName={node.name}
          rowKey={node.rowKey}
          depth={depth}
          selected={selectedRowKey === node.rowKey}
          pending={pendingRefKey === node.value.key}
          onPrimaryAction={onPrimaryAction}
          onOpenSubmenu={onOpenSubmenu}
        />
      );
    });
  };
  const hasRecent = sections.recent.length > 0;
  const hasLocal = sections.local.length > 0;
  const hasRemotes = sections.remotes.length > 0;
  const hasTags = sections.tags.length > 0;
  if (!hasRecent && !hasLocal && !hasRemotes && !hasTags) {
    return (
      <p className="px-2 py-3 text-center text-muted-foreground text-xs">
        {query.trim() ? 'No matches' : 'No branches'}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {renderSection(
        'recent',
        sections.recent.map((ref) => (
          <RefLeafRow
            key={`recent-row:${ref.key}`}
            refValue={ref}
            displayName={refLabel(ref)}
            rowKey={`recent:${ref.key}`}
            depth={0}
            selected={selectedRowKey === `recent:${ref.key}`}
            pending={pendingRefKey === ref.key}
            onPrimaryAction={onPrimaryAction}
            onOpenSubmenu={onOpenSubmenu}
          />
        )),
        hasRecent,
      )}
      {renderSection('local', renderNodes(sections.local, 0), hasLocal)}
      {renderSection(
        'remotes',
        sections.remotes.map((remote) => {
          const folderKey = `remote-root:${remote.remote}`;
          const remoteOpen = forceOpen || !collapsedFolders.has(folderKey);
          return (
            <div key={remote.remote} className="flex flex-col gap-0.5">
              <button
                type="button"
                data-git-menu-item="true"
                onClick={() => onToggleFolder(folderKey)}
                aria-expanded={remoteOpen}
                className="flex min-h-7 items-center gap-1 rounded-md py-1 pr-2 text-left text-[13px] outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/60"
                style={{ paddingLeft: 8 }}
              >
                {remoteOpen ? (
                  <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                {remoteOpen ? (
                  <FolderOpenIcon className="size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{remote.remote}</span>
              </button>
              {remoteOpen ? renderNodes(remote.tree, 1) : null}
            </div>
          );
        }),
        hasRemotes,
      )}
      {renderSection('tags', renderNodes(sections.tags, 0), hasTags)}
    </div>
  );
}

function RefLeafRow({
  refValue,
  displayName,
  rowKey,
  depth,
  selected,
  pending,
  onPrimaryAction,
  onOpenSubmenu,
}: {
  refValue: BranchRef;
  displayName: string;
  rowKey: string;
  depth: number;
  selected: boolean;
  pending: boolean;
  onPrimaryAction: (ref: BranchRef, rowKey: string, anchor: DOMRect) => void;
  onOpenSubmenu: (ref: BranchRef, rowKey: string, anchor: DOMRect) => void;
}) {
  const label = refValue.kind === 'remote' ? refValue.fullName : refValue.name;
  const current = refValue.kind === 'local' && refValue.branch.current;
  const ahead = refValue.kind === 'local' ? (refValue.branch.ahead ?? 0) : 0;
  const behind = refValue.kind === 'local' ? (refValue.branch.behind ?? 0) : 0;
  const gone = refValue.kind === 'local' && refValue.branch.gone === true;
  const upstream = refValue.kind === 'local' ? refValue.branch.upstream : null;
  const rowAnchor = (currentTarget: EventTarget & HTMLElement): DOMRect => {
    const wrap = currentTarget.closest<HTMLElement>('[data-git-menu-row-wrap]');
    return wrap?.getBoundingClientRect() ?? currentTarget.getBoundingClientRect();
  };
  const openSubmenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation();
    onOpenSubmenu(refValue, rowKey, rowAnchor(event.currentTarget));
  };
  return (
    <div
      data-git-menu-row-wrap="true"
      className={cn(
        'flex min-w-0 items-center rounded-md transition-colors',
        selected ? 'bg-muted/70 text-foreground' : 'hover:bg-muted/50',
      )}
      style={{ paddingLeft: 8 + depth * 14 }}
    >
      <button
        type="button"
        data-git-menu-item="true"
        data-git-menu-row={rowKey}
        onClick={(event) => onPrimaryAction(refValue, rowKey, rowAnchor(event.currentTarget))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') {
            event.preventDefault();
            onOpenSubmenu(refValue, rowKey, rowAnchor(event.currentTarget));
          }
        }}
        title={current ? `${label} (current branch)` : label}
        className="flex min-h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <RefIcon refValue={refValue} />
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{displayName}</span>
        {ahead > 0 ? (
          <span
            className="flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-status-ok"
            title={`Ahead of ${upstream ?? 'upstream'} by ${ahead}`}
          >
            <ArrowUpRightIcon className="size-3" />
            {ahead}
          </span>
        ) : null}
        {behind > 0 ? (
          <span
            className="flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-status-warn"
            title={`Behind ${upstream ?? 'upstream'} by ${behind}`}
          >
            <ArrowDownRightIcon className="size-3" />
            {behind}
          </span>
        ) : null}
        {gone ? (
          <span
            className="shrink-0 font-mono text-[11px] text-destructive"
            title="Upstream is gone"
          >
            gone
          </span>
        ) : null}
        {upstream ? (
          <span
            className="max-w-[45%] shrink-0 truncate font-mono text-[11px] text-muted-foreground/75"
            title={upstream}
          >
            {upstream}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        aria-label={`Actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={selected}
        onClick={openSubmenu}
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-md outline-none transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          selected ? 'text-foreground' : 'text-muted-foreground/80',
        )}
      >
        {pending ? (
          <Loader2Icon className="size-3.5 animate-spin" />
        ) : (
          <ChevronRightIcon className="size-4" />
        )}
      </button>
    </div>
  );
}

function RefIcon({ refValue }: { refValue: BranchRef }) {
  if (refValue.kind === 'tag') {
    return <TagIcon className="size-4 shrink-0 text-muted-foreground" />;
  }
  if (refValue.kind === 'local' && refValue.branch.current) {
    return <GitBranchIcon className="size-4 shrink-0 fill-amber-400/30 text-amber-500" />;
  }
  return <GitBranchIcon className="size-4 shrink-0 text-muted-foreground" />;
}
