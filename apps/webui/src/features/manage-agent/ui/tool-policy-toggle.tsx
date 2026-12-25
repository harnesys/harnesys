import type { PermissionGate } from 'harnesys';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';

const GATES = ['allow', 'ask', 'deny'] as const;

export function ToolPolicyToggle({
  value,
  disabled = false,
  testId,
  onChange,
}: {
  value: PermissionGate;
  disabled?: boolean;
  testId: (gate: PermissionGate) => string;
  onChange: (gate: PermissionGate) => void;
}) {
  return (
    <ToggleGroup
      className="ml-auto shrink-0"
      variant="segment"
      size="sm"
      value={[value]}
      disabled={disabled}
      onValueChange={(next) => {
        const gate = next[0];
        if (gate === 'allow' || gate === 'ask' || gate === 'deny') {
          onChange(gate);
        }
      }}
    >
      {GATES.map((gate) => (
        <ToggleGroupItem key={gate} value={gate} disabled={disabled} data-testid={testId(gate)}>
          {gate[0].toUpperCase() + gate.slice(1)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
