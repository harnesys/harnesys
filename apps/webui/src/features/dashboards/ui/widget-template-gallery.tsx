import type { WidgetTemplate } from '@harnesys/contracts';
import { WIDGET_TEMPLATES } from '@harnesys/contracts';
// The gallery appends add-on templates fetched for the current org; core templates are the fallback.
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { findIcon } from '../model/icon-options';

interface WidgetTemplateGalleryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (template: WidgetTemplate) => void;
  templates?: readonly WidgetTemplate[];
}

/** Starter docs offered behind "Add widget"; core and add-on templates share the contract shape. */
export function WidgetTemplateGallery({
  open,
  onOpenChange,
  onPick,
  templates = WIDGET_TEMPLATES,
}: WidgetTemplateGalleryProps): React.ReactNode {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        layoutKey="widget-template-gallery"
        className="sm:max-w-xl"
        data-testid="widget-template-gallery"
      >
        <DialogHeader>
          <DialogTitle>Add widget</DialogTitle>
          <DialogDescription>
            Start from a working document; everything stays editable in the inspector.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="grid grid-cols-2 gap-2">
            {templates.map((template) => {
              const TemplateIcon = findIcon(template.doc.icon);
              return (
                <button
                  key={template.id}
                  type="button"
                  className="flex h-full flex-col gap-1 rounded-xl border border-border/60 bg-card/60 px-3 py-2 text-left transition-colors hover:border-live/50 hover:bg-card/85"
                  onClick={() => onPick(template)}
                  data-testid={`widget-template-${template.id}`}
                >
                  <span className="flex items-center gap-1.5 font-medium text-[13px]">
                    {TemplateIcon ? (
                      <TemplateIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : null}
                    {template.title}
                  </span>
                  <span className="text-[11px] text-muted-foreground">{template.description}</span>
                  <span className="mt-auto font-mono text-[9px] text-muted-foreground/70">
                    {template.doc.items.length} items · {template.doc.sources.length} sources
                  </span>
                </button>
              );
            })}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
