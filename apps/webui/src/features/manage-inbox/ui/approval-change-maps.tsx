import {
  type AgentChangeBudgetChange,
  type AgentChangeExposureChange,
  type AgentChangeField,
  agentChangePluginChanges,
  agentChangeRecordChanges,
  agentChangeSourceLevelChanges,
} from '@harnesys/studio-shared';
import { ChangeArrow, EmptyNote, SourceValue } from './approval-change-primitives';

export function PermissionChanges({ field }: { field: AgentChangeField }) {
  const entries = agentChangeRecordChanges(field.before, field.after);
  if (entries.length === 0) {
    return <EmptyNote>No permission changes</EmptyNote>;
  }
  return (
    <div className="flex flex-col gap-1">
      {entries.map((entry) => (
        <div key={entry.key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-all font-mono text-[11.5px] text-foreground/85">
            {entry.key}
          </span>
          <span className="font-mono text-[11.5px] text-muted-foreground">
            {permissionText(entry.before)}
          </span>
          <ChangeArrow />
          <span className="font-mono text-[11.5px] text-foreground/90">
            {permissionText(entry.after)}
          </span>
        </div>
      ))}
    </div>
  );
}

function permissionText(value: unknown): string {
  if (value === 'allow') {
    return 'Allow';
  }
  if (value === 'ask') {
    return 'Ask';
  }
  if (value === 'deny') {
    return 'Block';
  }
  return 'None';
}

export function SourceLevels({
  field,
  resolveSource,
}: {
  field: AgentChangeField;
  resolveSource: (raw: string) => string | null;
}) {
  const changes = agentChangeSourceLevelChanges(field.before, field.after);
  if (changes.length === 0) {
    return <EmptyNote>No source level changes</EmptyNote>;
  }
  return (
    <div className="flex flex-col gap-1">
      {changes.map((change) => (
        <div key={change.source} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <SourceValue value={change.source} resolveSource={resolveSource} />
          <span className="font-mono text-[11.5px] text-muted-foreground">{change.before}</span>
          <ChangeArrow />
          <span className="font-mono text-[11.5px] text-foreground/90">{change.after}</span>
        </div>
      ))}
    </div>
  );
}

export function PluginChanges({ field }: { field: AgentChangeField }) {
  const changes = agentChangePluginChanges(field.before, field.after);
  if (changes.length === 0) {
    return <EmptyNote>No plugin changes</EmptyNote>;
  }
  return (
    <div className="flex flex-col gap-1">
      {changes.map((change) => (
        <div key={change.name} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-all font-mono text-[11.5px] text-foreground/85">
            {change.name}
          </span>
          <span className="font-mono text-[11.5px] text-muted-foreground">
            {change.before ? 'On' : 'Off'}
          </span>
          <ChangeArrow />
          <span className="font-mono text-[11.5px] text-foreground/90">
            {change.after ? 'On' : 'Off'}
          </span>
        </div>
      ))}
    </div>
  );
}

export function BudgetChanges({ changes }: { changes: AgentChangeBudgetChange[] }) {
  if (changes.length === 0) {
    return <EmptyNote>No budget changes</EmptyNote>;
  }
  return (
    <dl className="flex flex-col gap-1">
      {changes.map((change) => (
        <div
          key={change.label}
          className="grid grid-cols-[84px_minmax(0,1fr)] items-baseline gap-x-3"
        >
          <dt className="text-[11.5px] text-muted-foreground">{change.label}</dt>
          <dd className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-[11.5px]">
            <span className="break-words text-muted-foreground">{change.before}</span>
            <ChangeArrow />
            <span className="break-words text-foreground/90">{change.after}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ExposureView({ changes }: { changes: AgentChangeExposureChange[] }) {
  if (changes.length === 0) {
    return <EmptyNote>No exposure changes</EmptyNote>;
  }
  return (
    <div className="flex flex-col gap-1">
      {changes.map((change) => (
        <div key={change.tool} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-all font-mono text-[11.5px] text-foreground/85">
            {change.tool}
          </span>
          <span className="font-mono text-[11.5px] text-muted-foreground">{change.before}</span>
          <ChangeArrow />
          <span className="font-mono text-[11.5px] text-foreground/90">{change.after}</span>
        </div>
      ))}
    </div>
  );
}
