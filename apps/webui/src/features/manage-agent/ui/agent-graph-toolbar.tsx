import { useReactFlow } from '@xyflow/react';
import {
  DownloadIcon,
  LayoutTemplateIcon,
  Maximize2Icon,
  MinusIcon,
  PlusIcon,
  UploadIcon,
} from 'lucide-react';
import { type ChangeEvent, type ReactNode, useCallback, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { toast } from '@/shared/ui/toast';
import type { GraphRankdir, StudioGraphDocument } from '../model/agent-graph-document';
import { GRAPH_TEMPLATES, type GraphTemplate } from '../model/agent-graph-templates';
import { exportAgentGraph, readAgentGraphFile } from '../model/agent-graph-transfer';

export interface AgentGraphToolbarProps {
  agentName?: string;
  getDocument: () => StudioGraphDocument;
  onImported: (doc: StudioGraphDocument) => void;
  onApplyTemplate: (doc: StudioGraphDocument) => void;
  rankdir: GraphRankdir;
  onRankdirChange: (rankdir: GraphRankdir) => void;
  onAutoLayout: () => void;
}
export function AgentGraphToolbar({
  agentName,
  getDocument,
  onImported,
  onApplyTemplate,
  rankdir,
  onRankdirChange,
  onAutoLayout,
}: AgentGraphToolbarProps) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingTemplate, setPendingTemplate] = useState<GraphTemplate | null>(null);
  const onExport = useCallback(() => {
    const doc = getDocument();
    exportAgentGraph(doc, agentName ?? 'agent');
    toast.add({
      title: 'Graph exported',
      description: `${Object.keys(doc.nodes).length} nodes, ${doc.edges.length} edges`,
      type: 'success',
    });
  }, [agentName, getDocument]);
  const onPickFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) {
        return;
      }
      const result = await readAgentGraphFile(file);
      if (!result.doc) {
        toast.add({
          title: 'Import failed',
          description: result.error ?? 'invalid file',
          type: 'error',
        });
        return;
      }
      onImported(result.doc);
      toast.add({
        title: 'Graph imported',
        description:
          result.droppedEdges && result.droppedEdges > 0
            ? `${Object.keys(result.doc.nodes).length} nodes, ${result.doc.edges.length} edges; ${result.droppedEdges} dangling edges dropped`
            : `${Object.keys(result.doc.nodes).length} nodes, ${result.doc.edges.length} edges`,
        type: result.droppedEdges && result.droppedEdges > 0 ? 'warning' : 'success',
      });
    },
    [onImported],
  );
  return (
    <div className="pointer-events-auto absolute top-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-border/80 bg-popover/95 px-1 py-0.5 shadow-md backdrop-blur-sm">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              data-testid="graph-templates"
            >
              <LayoutTemplateIcon /> Templates
            </Button>
          }
        />
        <DropdownMenuContent align="start" className="w-72">
          {GRAPH_TEMPLATES.map((template) => (
            <DropdownMenuItem key={template.id} onClick={() => setPendingTemplate(template)}>
              <span className="flex flex-col">
                <span className="text-[12px]">{template.label}</span>
                <span className="text-[10px] text-muted-foreground leading-snug">
                  {template.description}
                </span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolbarDivider />
      <ToolbarIcon
        label="Zoom out"
        testId="graph-zoom-out"
        onClick={() => {
          void zoomOut({ duration: 200 });
        }}
      >
        <MinusIcon />
      </ToolbarIcon>
      <ToolbarIcon
        label="Zoom in"
        testId="graph-zoom-in"
        onClick={() => {
          void zoomIn({ duration: 200 });
        }}
      >
        <PlusIcon />
      </ToolbarIcon>
      <ToolbarIcon
        label="Fit graph to view"
        testId="graph-fit-view"
        onClick={() => {
          void fitView({ padding: 0.2, duration: 200 });
        }}
      >
        <Maximize2Icon />
      </ToolbarIcon>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="text-muted-foreground"
        title="Arrange nodes automatically"
        onClick={onAutoLayout}
      >
        Auto
      </Button>
      <ToolbarDivider />
      <Button
        type="button"
        variant={rankdir === 'TB' ? 'secondary' : 'ghost'}
        size="xs"
        className="text-muted-foreground"
        aria-pressed={rankdir === 'TB'}
        title="Top to bottom"
        onClick={() => onRankdirChange('TB')}
      >
        TB
      </Button>
      <Button
        type="button"
        variant={rankdir === 'LR' ? 'secondary' : 'ghost'}
        size="xs"
        className="text-muted-foreground"
        aria-pressed={rankdir === 'LR'}
        title="Left to right"
        onClick={() => onRankdirChange('LR')}
      >
        LR
      </Button>
      <ToolbarDivider />
      <ToolbarIcon label="Export graph as JSON" testId="graph-export" onClick={onExport}>
        <DownloadIcon />
      </ToolbarIcon>
      <ToolbarIcon
        label="Import graph from JSON"
        testId="graph-import"
        onClick={() => fileRef.current?.click()}
      >
        <UploadIcon />
      </ToolbarIcon>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        data-testid="graph-import-file"
        onChange={(event) => void onPickFile(event)}
      />
      <AlertDialog
        open={pendingTemplate !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingTemplate(null);
          }
        }}
      >
        <AlertDialogContent size="sm" data-testid="graph-template-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the graph with {pendingTemplate?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              The current nodes and edges are replaced. Nothing is saved until you press Save.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingTemplate) {
                  onApplyTemplate(pendingTemplate.build());
                }
                setPendingTemplate(null);
              }}
            >
              Replace graph
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
function ToolbarDivider() {
  return <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />;
}
function ToolbarIcon({
  label,
  testId,
  onClick,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="text-muted-foreground"
      aria-label={label}
      title={label}
      data-testid={testId}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
