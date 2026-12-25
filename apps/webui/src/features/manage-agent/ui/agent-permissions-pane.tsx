import type { ModeOp } from '@harnesys/studio-shared';
import type { PermissionGate, PermissionMap } from 'harnesys';
import { BotIcon, FilePenIcon, GlobeIcon, PlugIcon, TerminalIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Pane, RowList } from '@/shared/ui/capability-rows';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { PERM_OPS } from '../model/agent-permissions';
import { operationLabel } from '../model/operation-labels';

interface PermissionRowSpec {
  op: ModeOp;
  icon: ReactNode;
}
const PERMISSION_ROWS: PermissionRowSpec[] = [
  { op: 'fs.write', icon: <FilePenIcon /> },
  { op: 'process', icon: <TerminalIcon /> },
  { op: 'network', icon: <GlobeIcon /> },
  { op: 'mcp', icon: <PlugIcon /> },
  { op: 'agents', icon: <BotIcon /> },
];
interface AgentPermissionsPaneProps {
  value: PermissionMap | null;
  onChange: (next: PermissionMap) => void;
  isDelegate: boolean;
}
export function AgentPermissionsPane({ value, onChange, isDelegate }: AgentPermissionsPaneProps) {
  const rows = isDelegate
    ? PERMISSION_ROWS.filter((row) => PERM_OPS.includes(row.op))
    : PERMISSION_ROWS;
  const current = (op: ModeOp): PermissionGate => value?.[op] ?? 'ask';
  return (
    <Pane
      testId="agent-permissions-pane"
      label="Tool permissions"
      description="Whether available actions run right away. Run modes may restrict them further. Per-action Allow/Ask/Deny controls for action tools live in Capabilities → Tools."
    >
      {isDelegate ? (
        <p className="px-1 pb-2 text-muted-foreground text-xs">
          Subagents are capped further by the parent's run rights. “Ask” becomes “Deny” in spawn:
          nobody to ask.
        </p>
      ) : null}
      <RowList>
        {rows.map((row) => (
          <PermissionRow
            key={row.op}
            spec={row}
            gate={current(row.op)}
            onGateChange={(gate) => onChange({ ...(value ?? {}), [row.op]: gate })}
          />
        ))}
      </RowList>
    </Pane>
  );
}
function PermissionRow({
  spec,
  gate,
  onGateChange,
}: {
  spec: PermissionRowSpec;
  gate: PermissionGate;
  onGateChange: (gate: PermissionGate) => void;
}) {
  const { op, icon } = spec;
  const { label, description } = operationLabel(op);
  return (
    <div
      className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center"
      data-testid={`perm-row-${op}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          {icon ? (
            <span className="shrink-0 self-center text-muted-foreground [&_svg]:size-3.5">
              {icon}
            </span>
          ) : null}
          <span className="truncate font-medium text-sm">{label}</span>
        </div>
        <p className="text-muted-foreground text-xs leading-4">{description}</p>
      </div>
      <ToggleGroup
        variant="segment"
        className="max-sm:w-full"
        value={[gate]}
        onValueChange={(next) => {
          const value = next[0];
          if (isGate(value)) {
            onGateChange(value);
          }
        }}
      >
        <ToggleGroupItem value="allow" className="max-sm:flex-1">
          Allow
        </ToggleGroupItem>
        <ToggleGroupItem value="ask" className="max-sm:flex-1">
          Ask
        </ToggleGroupItem>
        <ToggleGroupItem value="deny" className="max-sm:flex-1">
          Deny
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
function isGate(value: string | undefined): value is PermissionGate {
  return value === 'allow' || value === 'ask' || value === 'deny';
}
