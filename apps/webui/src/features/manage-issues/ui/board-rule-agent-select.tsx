import { type Agent, topLevelAgents } from '@/entities/agent';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';

const FIELD_CLASS =
  'h-7 min-w-0 flex-1 rounded-[min(var(--radius-md),10px)] text-xs data-[size=sm]:rounded-[min(var(--radius-md),10px)]';

const CURRENT_ASSIGNEE_VALUE = '__current-assignee__';

export function AgentSelect({
  agents,
  value,
  emptyLabel,
  onChange,
}: {
  agents: Agent[];
  value: string;
  emptyLabel?: string;
  onChange: (agentId: string | null) => void;
}) {
  const selectableAgents = topLevelAgents(agents);
  const agentItems = selectableAgents.map((agent) => ({ value: agent.id, label: agent.name }));
  const items = emptyLabel
    ? [{ value: CURRENT_ASSIGNEE_VALUE, label: emptyLabel }, ...agentItems]
    : agentItems;

  return (
    <Select
      items={items}
      value={value || (emptyLabel ? CURRENT_ASSIGNEE_VALUE : null)}
      onValueChange={(next) => {
        const selected = String(next ?? '');
        onChange(selected === CURRENT_ASSIGNEE_VALUE ? null : selected);
      }}
    >
      <SelectTrigger size="sm" className={FIELD_CLASS}>
        <SelectValue placeholder="Agent">
          {(selectedValue: unknown) => {
            if (emptyLabel && selectedValue === CURRENT_ASSIGNEE_VALUE) {
              return emptyLabel;
            }
            const selected = selectableAgents.find((item) => item.id === selectedValue);
            if (!selected) {
              return 'Select an agent';
            }
            return <span className="truncate">{selected.name}</span>;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
