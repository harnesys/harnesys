import { ListTreeIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { useAllSection } from '../model/all-section.store';
import {
  ALL_KIND_LABELS,
  DISPLAY_OPTIONS_BY_KIND,
  type FoldableThreadKind,
} from '../model/all-threads-view';

export function KindDisplayMenu({
  kind,
  scope = 'active',
  testId = scope === 'archived' ? `archived-display-mode-${kind}` : `all-display-mode-${kind}`,
}: {
  kind: FoldableThreadKind;
  scope?: 'active' | 'archived';
  testId?: string;
}) {
  const mode = useAllSection((state) =>
    scope === 'archived' ? state.archivedDisplayModes[kind] : state.displayModes[kind],
  );
  const setDisplayMode = useAllSection((state) =>
    scope === 'archived' ? state.setArchivedDisplayMode : state.setDisplayMode,
  );
  const options = DISPLAY_OPTIONS_BY_KIND[kind];
  const current = options.find((option) => option.id === mode);
  const label = `${ALL_KIND_LABELS[kind]} display: ${current?.label ?? mode}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title={label}
            aria-label={label}
            data-testid={testId}
          />
        }
      >
        <ListTreeIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Display</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={mode}
            onValueChange={(value) => {
              const option = options.find((item) => item.id === value);
              if (option) {
                setDisplayMode(kind, option.id);
              }
            }}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={option.id}
                value={option.id}
                data-testid={`${testId}-${option.id}`}
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
