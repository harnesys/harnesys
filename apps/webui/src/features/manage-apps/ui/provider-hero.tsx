import type { AccountKindDescriptor } from '@harnesys/contracts';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function ConnectAction({
  kinds,
  busy,
  onPick,
}: {
  kinds: AccountKindDescriptor[];
  busy: boolean;
  onPick: (kind: AccountKindDescriptor) => void;
}) {
  if (kinds.length === 0) {
    return null;
  }
  if (kinds.length === 1) {
    const kind = kinds[0];
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => onPick(kind)}
        data-testid="apps-connect"
      >
        Connect
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            data-testid="apps-connect"
          />
        }
      >
        Connect
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {kinds.map((kind) => (
          <DropdownMenuItem key={kind.kind} onClick={() => onPick(kind)}>
            {kind.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
