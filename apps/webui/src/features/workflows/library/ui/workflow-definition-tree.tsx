import type { WorkflowDefinition } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  LayersIcon,
  WorkflowIcon,
} from 'lucide-react';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { isWorkflowArchived, workflowDefinitionMeta } from '../model/workflow-library';
import type { WorkflowTreeAvailability, WorkflowTreeNode } from '../model/workflow-tree';

interface WorkflowDefinitionTreeBaseProps {
  onOpen: (definition: WorkflowDefinition) => void;
  onArchive?: (definition: WorkflowDefinition) => void;
  onRestore?: (definition: WorkflowDefinition) => void;
  busy?: boolean;
}

export interface WorkflowDefinitionTreeProps extends WorkflowDefinitionTreeBaseProps {
  nodes: readonly WorkflowTreeNode[];
}

export function WorkflowDefinitionTree({
  nodes,
  onOpen,
  onArchive,
  onRestore,
  busy,
}: WorkflowDefinitionTreeProps) {
  return (
    <>
      {nodes.map((node) => (
        <WorkflowDefinitionTreeBranch
          key={node.key}
          node={node}
          depth={0}
          onOpen={onOpen}
          onArchive={onArchive}
          onRestore={onRestore}
          busy={busy}
        />
      ))}
    </>
  );
}

function WorkflowDefinitionTreeBranch({
  node,
  depth,
  onOpen,
  onArchive,
  onRestore,
  busy,
}: WorkflowDefinitionTreeBaseProps & {
  node: WorkflowTreeNode;
  depth: number;
}) {
  const hasChildren = node.children.length > 0;
  const badgeCount = hasChildren ? node.children.length : node.subflowCount;
  return (
    <div data-tree-key={node.key} data-depth={depth}>
      <div className="flex items-stretch" style={{ paddingLeft: depth * 14 }}>
        <DefinitionTreeRow
          node={node}
          badgeCount={badgeCount}
          onOpen={onOpen}
          onArchive={onArchive}
          onRestore={onRestore}
          busy={busy}
        />
      </div>
      {hasChildren ? (
        <div className="ml-[10px] border-border/50 border-l">
          <WorkflowDefinitionTree
            nodes={node.children}
            onOpen={onOpen}
            onArchive={onArchive}
            onRestore={onRestore}
            busy={busy}
          />
        </div>
      ) : null}
    </div>
  );
}

function DefinitionTreeRow({
  node,
  badgeCount,
  onOpen,
  onArchive,
  onRestore,
  busy = false,
}: {
  node: WorkflowTreeNode;
  badgeCount: number;
  onOpen: (definition: WorkflowDefinition) => void;
  onArchive?: (definition: WorkflowDefinition) => void;
  onRestore?: (definition: WorkflowDefinition) => void;
  busy?: boolean;
}) {
  const definition = node.definition;
  const missing = definition === null;
  const archived = definition !== null && isWorkflowArchived(definition);
  const testId = missing
    ? `workflow-definition-row-missing-${node.definitionId}`
    : `workflow-definition-row-${definition.id}`;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5">
      <button
        type="button"
        disabled={missing}
        onClick={() => {
          if (definition === null) {
            return;
          }
          onOpen(definition);
        }}
        data-testid={testId}
        data-node-key={node.key}
        data-availability={node.availability}
        title={missing ? `Workflow ${node.definitionId} is not available` : undefined}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-left transition-colors',
          missing ? 'cursor-default border-destructive/40 bg-destructive/5' : 'hover:bg-muted/40',
          node.matched === false && 'opacity-75',
        )}
      >
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-lg',
            missing
              ? 'bg-destructive/10 text-destructive'
              : 'bg-[color-mix(in_oklab,var(--sidebar-ring)_16%,transparent)] text-[color:var(--sidebar-ring)]',
          )}
        >
          {missing ? (
            <AlertTriangleIcon className="size-4" aria-hidden="true" />
          ) : (
            <WorkflowIcon className="size-4" aria-hidden="true" />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium text-sm">{node.label}</span>
            {definition === null ? null : (
              <span className="font-mono text-[10px] text-muted-foreground">{definition.slug}</span>
            )}
            {badgeCount > 0 ? (
              <span
                className="inline-flex shrink-0 items-center gap-0.5 rounded bg-muted px-1 py-0.5 font-mono text-[9px] text-muted-foreground"
                title={`${badgeCount} subflow${badgeCount === 1 ? '' : 's'}`}
                data-testid={`workflow-definition-subflows-${node.key}`}
              >
                <LayersIcon className="size-2.5" aria-hidden="true" />
                {badgeCount}
              </span>
            ) : null}
            {node.cycle ? (
              <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] text-amber-600 dark:text-amber-400">
                cycle
              </span>
            ) : null}
            {node.truncated ? (
              <span className="rounded bg-muted px-1 py-0.5 text-[9px] text-muted-foreground">
                nested deeper
              </span>
            ) : null}
          </span>
          <span className="truncate text-muted-foreground text-xs">
            {definition === null
              ? `Unavailable workflow ${node.definitionId}`
              : definition.description || workflowDefinitionMeta(definition)}
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <AvailabilityBadge
            availability={node.availability}
            hasActiveVersion={Boolean(definition?.activeVersionId)}
            archived={archived}
          />
          <span className="font-mono text-[10px] text-muted-foreground">
            {definition === null ? 'missing' : relativeTimeText(definition.updatedAt)}
          </span>
        </div>
      </button>
      {definition === null ? null : (
        <DefinitionRowAction
          definition={definition}
          archived={archived}
          busy={busy}
          onArchive={onArchive}
          onRestore={onRestore}
        />
      )}
    </div>
  );
}

function DefinitionRowAction({
  definition,
  archived,
  busy,
  onArchive,
  onRestore,
}: {
  definition: WorkflowDefinition;
  archived: boolean;
  busy: boolean;
  onArchive?: (definition: WorkflowDefinition) => void;
  onRestore?: (definition: WorkflowDefinition) => void;
}) {
  if (archived) {
    if (onRestore === undefined) {
      return null;
    }
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy}
        aria-label={`Restore ${definition.name}`}
        data-testid={`workflow-library-restore-${definition.id}`}
        className="text-muted-foreground hover:text-foreground"
        onClick={() => onRestore(definition)}
      >
        <ArchiveRestoreIcon className="size-3.5" />
      </Button>
    );
  }
  if (onArchive === undefined) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      disabled={busy}
      aria-label={`Archive ${definition.name}`}
      data-testid={`workflow-delete-${definition.id}`}
      className="text-muted-foreground hover:text-destructive"
      onClick={() => onArchive(definition)}
    >
      <ArchiveIcon className="size-3.5" />
    </Button>
  );
}

function AvailabilityBadge({
  availability,
  hasActiveVersion,
  archived,
}: {
  availability: WorkflowTreeAvailability;
  hasActiveVersion: boolean;
  archived: boolean;
}) {
  if (archived) {
    return (
      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
        archived
      </span>
    );
  }
  if (availability === 'missing') {
    return (
      <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive">
        missing
      </span>
    );
  }
  if (availability === 'unpublished') {
    return (
      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
        unpublished
      </span>
    );
  }
  if (availability === 'draft' && !hasActiveVersion) {
    return (
      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400">
        draft
      </span>
    );
  }
  return (
    <span className="rounded bg-status-ok/15 px-1.5 py-0.5 text-[10px] text-status-ok">active</span>
  );
}
