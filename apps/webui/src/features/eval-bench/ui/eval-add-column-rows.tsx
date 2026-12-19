import type { AgentPublic, EvalExternalRunnerInfo, EvalVariantView } from '@harnesys/contracts';
import { CheckIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { primaryModelText, variantModelText } from '../model/eval-model';

export function unavailableHint(runner: EvalExternalRunnerInfo): string {
  if (runner.unavailableReason === 'binary_missing') {
    return runner.minimumVersion
      ? `CLI binary not found on the server host. Install ${runner.label} ${runner.minimumVersion}+ or add its directory to Toolchain → Extra PATH directories.`
      : 'CLI binary not found on the server host. Add its directory to Toolchain → Extra PATH directories.';
  }
  if (runner.unavailableReason === 'auth_missing') {
    return 'CLI is not signed in on the server host.';
  }
  if (runner.unavailableReason === 'version_unsupported') {
    if (runner.minimumVersion === undefined) {
      return `${runner.label} version is not supported on the server host.`;
    }
    if (runner.installedVersion !== undefined) {
      return `${runner.label} ${runner.minimumVersion}+ is required (found ${runner.installedVersion}). Upgrade the CLI on the server host.`;
    }
    return `Could not determine the ${runner.label} version. Install ${runner.label} ${runner.minimumVersion}+ on the server host.`;
  }
  return 'Unavailable on the server host.';
}

export function availableHint(runner: EvalExternalRunnerInfo): string {
  const base = 'Adds with the runner default model; edit model, effort, and variant in settings.';
  if (runner.minimumVersion === undefined) {
    return base;
  }
  const found = runner.installedVersion === undefined ? '' : ` (found ${runner.installedVersion})`;
  return `Requires ${runner.label} ${runner.minimumVersion}+${found}. ${base}`;
}

export function agentKey(agentId: string): string {
  return `agent:${agentId}`;
}

export function runnerKey(runnerId: string): string {
  return `external:${runnerId}`;
}

export function variantKey(variantId: string): string {
  return `variant:${variantId}`;
}

export function variantMatches(variant: EvalVariantView, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  const haystack = `${variant.name} ${variant.id} ${variantModelText(variant)}`.toLowerCase();
  return haystack.includes(query);
}

export function agentMatches(agent: AgentPublic, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  const haystack =
    `${agent.name} ${agent.role} ${primaryModelText(agent.primaryModel)}`.toLowerCase();
  return haystack.includes(query);
}

export function runnerMatches(runner: EvalExternalRunnerInfo, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  const hint = runner.available ? availableHint(runner) : unavailableHint(runner);
  return `${runner.label} ${runner.id} ${hint}`.toLowerCase().includes(query);
}

export function SelectableRow({
  checked,
  disabled,
  onToggle,
  icon,
  title,
  subtitle,
  badge,
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  icon: ReactNode;
  title: string;
  subtitle: string;
  badge?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      aria-pressed={checked}
      className={cn(
        'flex min-w-0 items-center gap-2 rounded-lg border bg-card/50 px-2.5 py-2 text-left transition-colors',
        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:bg-muted/40',
      )}
    >
      <span
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-[4px] border',
          checked ? 'border-live bg-live text-white' : 'border-input bg-transparent',
        )}
        aria-hidden="true"
      >
        {checked ? <CheckIcon className="size-3.5" /> : null}
      </span>
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-sm">{title}</span>
          {badge}
        </span>
        <span className="truncate text-muted-foreground text-xs" title={subtitle}>
          {subtitle}
        </span>
      </span>
    </button>
  );
}
