import {
  type AgentChangeField,
  agentChangeBudgetChanges,
  agentChangeDisplayValue,
  agentChangeExposureChanges,
  agentChangeListDelta,
  agentChangeModeChanges,
  agentChangeWorkspaceText,
} from '@harnesys/studio-shared';
import { cn } from '@/shared/lib/utils';
import {
  BudgetChanges,
  ExposureView,
  PermissionChanges,
  PluginChanges,
  SourceLevels,
} from './approval-change-maps';
import { DeltaList, PlainPair, sourceDisplay } from './approval-change-primitives';
import { ModeChanges } from './approval-mode-changes';

export function ApprovalChangeField({
  field,
  resolveSource,
}: {
  field: AgentChangeField;
  resolveSource: (raw: string) => string | null;
}) {
  return (
    <section className="grid grid-cols-[84px_minmax(0,1fr)] items-baseline gap-x-3 py-2.5">
      <h4 className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
        {field.label}
      </h4>
      <div className="min-w-0">
        <FieldBody field={field} resolveSource={resolveSource} />
      </div>
    </section>
  );
}

function FieldBody({
  field,
  resolveSource,
}: {
  field: AgentChangeField;
  resolveSource: (raw: string) => string | null;
}) {
  switch (field.kind) {
    case 'tools':
    case 'list':
      return <DeltaList delta={agentChangeListDelta(field.before, field.after)} />;
    case 'sources':
      return (
        <DeltaList
          delta={agentChangeListDelta(field.before, field.after)}
          formatValue={(value) => sourceDisplay(value, resolveSource)}
        />
      );
    case 'modes': {
      const changes = agentChangeModeChanges(field.before, field.after);
      if (changes === null) {
        return (
          <PlainPair
            before={agentChangeDisplayValue(field.before)}
            after={agentChangeDisplayValue(field.after)}
          />
        );
      }
      return <ModeChanges changes={changes} />;
    }
    case 'permissions':
      return <PermissionChanges field={field} />;
    case 'budget':
      return <BudgetChanges changes={agentChangeBudgetChanges(field.before, field.after)} />;
    case 'source-levels':
      return <SourceLevels field={field} resolveSource={resolveSource} />;
    case 'plugins':
      return <PluginChanges field={field} />;
    case 'exposure':
      return <ExposureView changes={agentChangeExposureChanges(field.before, field.after)} />;
    case 'mode':
      return <PlainPair before={modeText(field.before)} after={modeText(field.after)} />;
    case 'workspace':
      return (
        <PlainPair
          before={agentChangeWorkspaceText(field.before)}
          after={agentChangeWorkspaceText(field.after)}
        />
      );
    default:
      return <ScalarField field={field} />;
  }
}

function ScalarField({ field }: { field: AgentChangeField }) {
  const before = agentChangeDisplayValue(field.before);
  const after = agentChangeDisplayValue(field.after);
  const stacked =
    before.length > 48 ||
    after.length > 48 ||
    before.includes('\n') ||
    after.includes('\n') ||
    before.includes(' ') ||
    after.includes(' ');
  if (!stacked) {
    return <PlainPair before={before} after={after} />;
  }
  const mono =
    before.startsWith('{') ||
    before.startsWith('[') ||
    after.startsWith('{') ||
    after.startsWith('[');
  return (
    <div className="flex flex-col gap-1.5">
      <TextBlock label="Before" value={before} muted mono={mono} />
      <TextBlock label="After" value={after} mono={mono} />
    </div>
  );
}

function TextBlock({
  label,
  value,
  muted = false,
  mono = false,
}: {
  label: string;
  value: string;
  muted?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="grid grid-cols-[44px_minmax(0,1fr)] items-baseline gap-2">
      <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
        {label}
      </span>
      <span
        className={cn(
          'min-w-0 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed',
          muted ? 'text-muted-foreground' : 'text-foreground/90',
          mono && 'max-h-40 overflow-auto font-mono text-[11px]',
        )}
      >
        {value}
      </span>
    </div>
  );
}

function modeText(value: unknown): string {
  if (value === null || value === undefined) {
    return 'None';
  }
  return agentChangeDisplayValue(value);
}
