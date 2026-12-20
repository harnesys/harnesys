import type { WorkflowDefinition } from '@harnesys/contracts';
import { AlertTriangleIcon, ChevronRightIcon, LayersIcon, Trash2Icon, WorkflowIcon } from 'lucide-react';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { workflowDefinitionMeta } from '../model/workflow-library';
import type { WorkflowTreeAvailability, WorkflowTreeNode } from '../model/workflow-tree';

interface WorkflowDefinitionTreeBaseProps {
  collapsedKeys: readonly string[];
  searchActive: boolean;
  onToggle: (key: string) => void;
  onOpen: (definition: WorkflowDefinition) => void;
  onDelete?: (definition: WorkflowDefinition) => void;
  deleting?: boolean;
}

export interface WorkflowDefinitionTreeProps extends WorkflowDefinitionTreeBaseProps {
  nodes: readonly WorkflowTreeNode[];
}

export function WorkflowDefinitionTree({
  nodes,
  collapsedKeys,
  searchActive,
  onToggle,
  onOpen,
  onDelete,
  deleting,
}: WorkflowDefinitionTreeProps) {
  return (
    <>
      {nodes.map((node) => (
        <WorkflowDefinitionTreeBranch
          key={node.key}
          node={node}
          depth={0}
          collapsedKeys={collapsedKeys}
          searchActive={searchActive}
          onToggle={onToggle}
          onOpen={onOpen}
          onDelete={onDelete}
          deleting={deleting}
        />
      ))}
    </>
  );
}

function WorkflowDefinitionTreeBranch({
  node,
  depth,
  collapsedKeys,
  searchActive,
  onToggle,
  onOpen,
  onDelete,
  deleting,
}: WorkflowDefinitionTreeBaseProps & {
  node: WorkflowTreeNode;
  depth: number;
}) {
  const hasChildren = node.children.length > 0;
  const expanded = hasChildren && (searchActive || !collapsedKeys.includes(node.key));
  const badgeCount = hasChildren ? node.children.length : node.subflowCount;
  return (
    <div data-tree-key={node.key} data-depth={depth}>
      <div className="flex items-stretch gap-0.5" style={{ paddingLeft: depth * 14 }}>
        {hasChildren ? (
          <button
            type="button"
            className="flex w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse ${node.label}` : `Expand ${node.label}`}
            data-testid={`workflow-definition-toggle-${node.key}`}
            onClick={() => onToggle(node.key)}
          >
            <ChevronRightIcon
              className={cn('size-3.5 transition-transform', expanded && 'rotate-90')}
              aria-hidden="true"
            />
          </button>
        ) : (
          <span className="w-5 shrink-0" aria-hidden="true" />
        )}
        <DefinitionTreeRow
          node={node}
          badgeCount={badgeCount}
          onOpen={onOpen}
          onDelete={onDelete}
          deleting={deleting}
        />
      </div>
      {expanded ? (
        <div className="ml-[10px] border-border/50 border-l">
          <WorkflowDefinitionTree
            nodes={node.children}
            collapsedKeys={collapsedKeys}
            searchActive={searchActive}
            onToggle={onToggle}
            onOpen={onOpen}
            onDelete={onDelete}
            deleting={deleting}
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
  onDelete,
  deleting = false,
}: {
  node: WorkflowTreeNode;
  badgeCount: number;
  onOpen: (definition: WorkflowDefinition) => void;
  onDelete?: (definition: WorkflowDefinition) => void;
  deleting?: boolean;
}) {
  const definition = node.definition;
  const missing = definition === null;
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
          />
          <span className="font-mono text-[10px] text-muted-foreground">
            {definition === null ? 'missing' : relativeTimeText(definition.updatedAt)}
          </span>
        </div>
      </button>
      {definition !== null && onDelete !== undefined ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={deleting}
          aria-label={`Delete ${definition.name}`}
          data-testid={`workflow-delete-${definition.id}`}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => onDelete(definition)}
        >
          <Trash2Icon className="size-3.5" />
        </Button>
      ) : null}
    </div>
  );
}

function AvailabilityBadge({
  availability,
  hasActiveVersion,
}: {
  availability: WorkflowTreeAvailability;
  hasActiveVersion: boolean;
}) {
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
