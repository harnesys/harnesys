import { GripVerticalIcon, Settings2Icon } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDepartmentStore } from '@/entities/department';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Label } from '@/shared/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { useAllSection } from '../model/all-section.store';
import {
  ALL_KIND_LABELS,
  ALL_SCOPE_MINE,
  ALL_SCOPE_ORG,
  ALL_THREAD_KINDS,
  ALL_VIEW_OPTIONS,
  type AllThreadKind,
} from '../model/all-threads-view';

export function AllConfigureMenu() {
  const orgId = useOrgId() ?? '';
  const departments = useDepartmentStore(
    useShallow((state) =>
      orgId
        ? state.items
            .filter((item) => item.orgId === orgId)
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    ),
  );
  const unitScopes = useAllSection((state) => state.unitScopes);
  const views = useAllSection((state) => state.views);
  const kindOrder = useAllSection((state) => state.kindOrder);
  const hiddenKinds = useAllSection((state) => state.hiddenKinds);
  const toggleUnitScope = useAllSection((state) => state.toggleUnitScope);
  const toggleView = useAllSection((state) => state.toggleView);
  const toggleKindHidden = useAllSection((state) => state.toggleKindHidden);
  const reorderKind = useAllSection((state) => state.reorderKind);
  const resetSections = useAllSection((state) => state.resetSections);
  const [dragging, setDragging] = useState<AllThreadKind | null>(null);
  const orderChanged = kindOrder.some((kind, index) => kind !== ALL_THREAD_KINDS[index]);
  const customized = hiddenKinds.length > 0 || orderChanged;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Configure view"
            aria-label="Configure view"
            data-testid="all-configure"
            className="relative"
          />
        }
      >
        <Settings2Icon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
        {customized ? (
          <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-sidebar-foreground/60">
            <span className="sr-only">Custom view</span>
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={4} className="w-64 p-2">
        <div className="px-1 pb-0.5 font-medium text-[11px] text-muted-foreground">Unit</div>
        <div className="flex flex-col gap-0.5">
          <Label
            htmlFor="all-unit-org"
            className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 font-normal text-xs hover:bg-muted/60"
          >
            <Checkbox
              id="all-unit-org"
              checked={unitScopes.includes(ALL_SCOPE_ORG)}
              onCheckedChange={() => toggleUnitScope(ALL_SCOPE_ORG)}
            />
            <span className="truncate">Org-wide</span>
          </Label>
          <Label
            htmlFor="all-unit-mine"
            className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 font-normal text-xs hover:bg-muted/60"
          >
            <Checkbox
              id="all-unit-mine"
              checked={unitScopes.includes(ALL_SCOPE_MINE)}
              onCheckedChange={() => toggleUnitScope(ALL_SCOPE_MINE)}
            />
            <span className="truncate">Only mine</span>
          </Label>
          {departments.map((department) => {
            const id = `all-unit-${department.id}`;
            return (
              <Label
                key={department.id}
                htmlFor={id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 font-normal text-xs hover:bg-muted/60"
              >
                <Checkbox
                  id={id}
                  checked={unitScopes.includes(department.id)}
                  onCheckedChange={() => toggleUnitScope(department.id)}
                />
                <span className="truncate">{department.name}</span>
              </Label>
            );
          })}
        </div>
        <div className="my-2 h-px bg-border" />
        <div className="px-1 pb-0.5 font-medium text-[11px] text-muted-foreground">View</div>
        <div className="flex flex-col gap-0.5">
          {ALL_VIEW_OPTIONS.map((option) => {
            const id = `all-view-${option.id}`;
            return (
              <Label
                key={option.id}
                htmlFor={id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 font-normal text-xs hover:bg-muted/60"
              >
                <Checkbox
                  id={id}
                  checked={views.includes(option.id)}
                  onCheckedChange={() => toggleView(option.id)}
                />
                <span className="truncate">{option.label}</span>
              </Label>
            );
          })}
        </div>
        <div className="my-2 h-px bg-border" />
        <div className="px-1 pb-0.5 font-medium text-[11px] text-muted-foreground">Sections</div>
        {kindOrder.map((kind) => {
          const visible = !hiddenKinds.includes(kind);
          return (
            <fieldset
              key={kind}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', kind);
                setDragging(kind);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging) {
                  reorderKind(dragging, kind);
                }
                setDragging(null);
              }}
              onDragEnd={() => setDragging(null)}
              className={cn(
                'm-0 flex cursor-grab items-center gap-2 rounded-md border-0 px-1 py-0.5 transition-colors hover:bg-muted/60',
                dragging === kind && 'opacity-50',
              )}
              data-testid={`all-sections-row-${kind}`}
            >
              <Checkbox
                checked={visible}
                aria-label={`Show ${ALL_KIND_LABELS[kind]}`}
                onCheckedChange={() => toggleKindHidden(kind)}
              />
              <span
                className={cn(
                  'min-w-0 flex-1 truncate text-xs',
                  !visible && 'text-muted-foreground/60',
                )}
              >
                {ALL_KIND_LABELS[kind]}
              </span>
              <GripVerticalIcon className="size-3 shrink-0 text-muted-foreground/40" />
            </fieldset>
          );
        })}
        {customized ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="mt-1 w-full"
            data-testid="all-sections-reset"
            onClick={resetSections}
          >
            Reset
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
