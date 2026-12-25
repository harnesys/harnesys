import { GripVerticalIcon } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDepartmentStore } from '@/entities/department';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Label } from '@/shared/ui/label';
import { useAllSection } from '../model/all-section.store';
import {
  ALL_KIND_LABELS,
  ALL_SCOPE_MINE,
  ALL_SCOPE_ORG,
  ALL_THREAD_KINDS,
  ALL_VIEW_OPTIONS,
  type AllThreadKind,
  DEFAULT_HIDDEN_KINDS,
} from '../model/all-threads-view';

const ROW_CLASS =
  'flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 font-normal text-xs hover:bg-muted/60';

function UnitRow({
  id,
  label,
  checked,
  onToggle,
}: {
  id: string;
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <Label htmlFor={id} className={ROW_CLASS}>
      <Checkbox id={id} checked={checked} onCheckedChange={onToggle} />
      <span className="truncate">{label}</span>
    </Label>
  );
}

export function AllUnitOptions() {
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
  const toggleUnitScope = useAllSection((state) => state.toggleUnitScope);
  return (
    <div className="flex flex-col gap-0.5">
      <UnitRow
        id="all-unit-org"
        label="Org-wide"
        checked={unitScopes.includes(ALL_SCOPE_ORG)}
        onToggle={() => toggleUnitScope(ALL_SCOPE_ORG)}
      />
      <UnitRow
        id="all-unit-mine"
        label="Only mine"
        checked={unitScopes.includes(ALL_SCOPE_MINE)}
        onToggle={() => toggleUnitScope(ALL_SCOPE_MINE)}
      />
      {departments.map((department) => (
        <UnitRow
          key={department.id}
          id={`all-unit-${department.id}`}
          label={department.name}
          checked={unitScopes.includes(department.id)}
          onToggle={() => toggleUnitScope(department.id)}
        />
      ))}
    </div>
  );
}

export function AllViewOptions() {
  const views = useAllSection((state) => state.views);
  const toggleView = useAllSection((state) => state.toggleView);
  return (
    <div className="flex flex-col gap-0.5">
      {ALL_VIEW_OPTIONS.map((option) => {
        const id = `all-view-${option.id}`;
        return (
          <UnitRow
            key={option.id}
            id={id}
            label={option.label}
            checked={views.includes(option.id)}
            onToggle={() => toggleView(option.id)}
          />
        );
      })}
    </div>
  );
}

export function AllSectionsOptions() {
  const kindOrder = useAllSection((state) => state.kindOrder);
  const hiddenKinds = useAllSection((state) => state.hiddenKinds);
  const toggleKindHidden = useAllSection((state) => state.toggleKindHidden);
  const reorderKind = useAllSection((state) => state.reorderKind);
  const resetSections = useAllSection((state) => state.resetSections);
  const [dragging, setDragging] = useState<AllThreadKind | null>(null);
  const orderChanged = kindOrder.some((kind, index) => kind !== ALL_THREAD_KINDS[index]);
  const hiddenChanged =
    hiddenKinds.length !== DEFAULT_HIDDEN_KINDS.length ||
    hiddenKinds.some((kind) => !DEFAULT_HIDDEN_KINDS.includes(kind));
  const customized = hiddenChanged || orderChanged;
  return (
    <>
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
    </>
  );
}
