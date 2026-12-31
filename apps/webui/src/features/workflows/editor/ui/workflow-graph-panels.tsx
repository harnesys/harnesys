import { ArrowLeftIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { TextInspectorField } from './workflow-inspector-fields';

export function EdgeInspector({
  edgeId,
  label,
  from,
  to,
  fromHandle,
  readOnly,
  onChangeLabel,
  onDelete,
  onClose,
}: {
  edgeId: string;
  label: string | undefined;
  from: string;
  to: string;
  fromHandle: string;
  readOnly: boolean;
  onChangeLabel: (label: string | undefined) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-edge-inspector">
      <header className="flex shrink-0 items-center gap-2 border-border border-b px-3 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="-ml-1 shrink-0"
          aria-label="Close inspector"
          title="Back to workflow overview"
          data-testid="workflow-edge-inspector-close"
          onClick={onClose}
        >
          <ArrowLeftIcon />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-xs">Edge</p>
          <p className="truncate font-mono text-[10px] text-muted-foreground">{edgeId}</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="flex flex-col gap-3">
          <p className="break-all rounded-md border border-border/60 bg-muted/20 px-2 py-1.5 font-mono text-[10px] text-muted-foreground">
            {from}:{fromHandle} → {to}
          </p>
          <TextInspectorField
            id="wf-edge-label"
            label="Label"
            value={label ?? ''}
            placeholder="Default handle label"
            disabled={readOnly}
            onChange={(value) => {
              if (!readOnly) {
                onChangeLabel(value.length === 0 ? undefined : value);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit text-destructive"
            disabled={readOnly}
            onClick={onDelete}
            data-testid="workflow-edge-delete"
          >
            Remove edge
          </Button>
        </div>
      </div>
    </div>
  );
}
