import type { StatusCategory } from '@harnesys/contracts';
import { Columns3Icon, PlusIcon } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { STATUS_CATEGORY_OPTIONS } from '../model/board-columns';

const CATEGORY_HINTS: Record<StatusCategory, string> = {
  backlog: 'Cards wait here. Runs do not settle in backlog columns.',
  started: 'Cards work here. Connect settle edges to move them onward.',
  finished: 'Terminal column. Completed cards stop here.',
  cancelled: 'Terminal column. Cancelled cards stop here.',
};

export interface NewColumnDraft {
  label: string;
  category: StatusCategory;
  isEntry: boolean;
}

export function BoardFlowAddColumn({
  onCreate,
}: {
  onCreate: (draft: NewColumnDraft) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<StatusCategory>('backlog');
  const [isEntry, setIsEntry] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const reset = () => {
    setLabel('');
    setCategory('backlog');
    setIsEntry(false);
  };
  const close = () => {
    if (submitting) {
      return;
    }
    setOpen(false);
    reset();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = label.trim();
    if (trimmed === '' || submitting) {
      return;
    }
    setSubmitting(true);
    const created = await onCreate({ label: trimmed, category, isEntry });
    setSubmitting(false);
    if (created) {
      setOpen(false);
      reset();
    }
  };
  if (!open) {
    return (
      <Button
        size="sm"
        variant="secondary"
        className="gap-1.5 shadow-md"
        data-testid="board-flow-add-column"
        onClick={() => setOpen(true)}
      >
        <PlusIcon aria-hidden="true" className="size-3.5" />
        Add column
      </Button>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        }
      }}
      className="flex w-72 flex-col gap-2.5 rounded-lg border bg-popover p-3 shadow-lg"
      data-testid="board-flow-add-column-form"
    >
      <div className="flex items-center gap-1.5 font-medium text-xs">
        <Columns3Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
        New column
      </div>
      <div className="flex flex-col gap-1">
        <label
          htmlFor="board-flow-add-column-name"
          className="font-medium text-[10px] text-muted-foreground uppercase tracking-wider"
        >
          Name
        </label>
        <Input
          id="board-flow-add-column-name"
          autoFocus
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="e.g. In Review"
          className="h-8 text-xs"
          data-testid="board-flow-add-column-name"
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
          Category
        </span>
        <Select
          items={STATUS_CATEGORY_OPTIONS}
          value={category}
          onValueChange={(value) => setCategory(String(value) as StatusCategory)}
        >
          <SelectTrigger
            size="sm"
            className="w-full text-xs"
            data-testid="board-flow-add-column-category"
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
        <p className="text-[10px] text-muted-foreground leading-snug">{CATEGORY_HINTS[category]}</p>
      </div>
      <label
        htmlFor="board-flow-add-column-entry"
        className="flex cursor-default items-center justify-between gap-2 rounded-md border px-2 py-1.5"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-[11px]">Entry column</span>
          <span className="text-[10px] text-muted-foreground leading-snug">
            New issues are created here. Replaces the current entry column.
          </span>
        </span>
        <Switch
          id="board-flow-add-column-entry"
          size="sm"
          checked={isEntry}
          data-testid="board-flow-add-column-entry"
          onCheckedChange={(checked) => setIsEntry(checked)}
        />
      </label>
      <div className="flex justify-end gap-1.5">
        <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={close}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={label.trim() === '' || submitting}
          data-testid="board-flow-add-column-submit"
        >
          {submitting ? 'Adding…' : 'Add column'}
        </Button>
      </div>
    </form>
  );
}
