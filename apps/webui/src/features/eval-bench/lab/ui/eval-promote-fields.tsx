import type { AgentLevel } from '@harnesys/contracts';
import { useId } from 'react';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Spinner } from '@/shared/ui/spinner';

export interface SelectOption {
  value: string;
  label: string;
}

export interface PromoteNewAgentValues {
  name: string;
  role: string;
  level: AgentLevel;
  departmentId: string;
}

const LEVEL_OPTIONS: SelectOption[] = [
  { value: 'top', label: 'Top-level agent' },
  { value: 'delegate', label: 'Delegate agent' },
];

export function EvalPromoteExistingPicker({
  pending,
  errorMessage,
  agentItems,
  value,
  onChange,
}: {
  pending: boolean;
  errorMessage: string | null;
  agentItems: SelectOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  if (pending) {
    return (
      <div className="flex items-center justify-center py-4 text-muted-foreground">
        <Spinner className="size-4" />
      </div>
    );
  }
  if (errorMessage) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Could not load agents: {errorMessage}
      </p>
    );
  }
  if (agentItems.length === 0) {
    return <p className="text-muted-foreground text-sm">No active agents to promote into.</p>;
  }
  return (
    <Select
      items={agentItems}
      value={value || undefined}
      onValueChange={(next) => {
        if (typeof next === 'string') {
          onChange(next);
        }
      }}
    >
      <SelectTrigger className="w-full" aria-label="Target agent">
        <SelectValue placeholder="Select an existing agent" />
      </SelectTrigger>
      <SelectContent align="start">
        {agentItems.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function EvalPromoteNewFields({
  values,
  departmentItems,
  departmentsError,
  onChange,
}: {
  values: PromoteNewAgentValues;
  departmentItems: SelectOption[];
  departmentsError: string | null;
  onChange: (patch: Partial<PromoteNewAgentValues>) => void;
}) {
  const nameId = useId();
  const roleId = useId();
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/10 p-2.5">
      <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
        New agent details
      </span>
      <label htmlFor={nameId} className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground text-xs">Name</span>
        <Input
          id={nameId}
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="Agent name"
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label htmlFor={roleId} className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground text-xs">Role</span>
          <Input
            id={roleId}
            value={values.role}
            onChange={(event) => onChange({ role: event.target.value })}
            placeholder="Role"
          />
        </label>
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground text-xs">Level</span>
          <Select
            items={LEVEL_OPTIONS}
            value={values.level}
            onValueChange={(next) => {
              if (next === 'top' || next === 'delegate') {
                onChange({ level: next });
              }
            }}
          >
            <SelectTrigger className="w-full" aria-label="Agent level">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {LEVEL_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground text-xs">Department</span>
        <Select
          items={departmentItems}
          value={values.departmentId}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              onChange({ departmentId: next });
            }
          }}
        >
          <SelectTrigger className="w-full" aria-label="Department">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            {departmentItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {departmentsError ? (
          <span className="text-muted-foreground text-xs">
            Departments unavailable: {departmentsError}
          </span>
        ) : null}
      </div>
      <p className="text-muted-foreground text-xs">
        The new agent will be created from this participant&apos;s settings (instructions, role,
        level, skills, tools, packs, config and limits).
      </p>
    </div>
  );
}
