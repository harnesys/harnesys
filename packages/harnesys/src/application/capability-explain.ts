import type { PackAssignment, PackOverride } from '../domain/pack.ts';
import type { ToolDefinition, ToolExposure } from '../ports/tools.ts';
export type CapabilitySource = string;
export const PACK_PREFIX = 'pack:';
export interface RunToolEntry {
  def: ToolDefinition;
  exposure: ToolExposure;
  source: CapabilitySource;
}
export type RunRegistry = Map<string, RunToolEntry>;
export function projectToolRegistry(registry: RunRegistry): Map<string, ToolDefinition> {
  return new Map(
    [...registry].map(([name, entry]) => [
      name,
      { ...entry.def, exposure: entry.exposure, source: entry.source },
    ]),
  );
}
export type ExplainKind = 'tool' | 'pack' | 'skill' | 'mcp' | 'hook' | 'subagent' | 'note' | 'path';
export type ExplainStatus =
  | 'granted'
  | 'deferred'
  | 'disabled'
  | 'misconfigured'
  | 'runtime-unavailable'
  | 'dropped-by-mode'
  | 'denied-by-universe'
  | 'denied-by-permission'
  | 'overrode-host';
export interface ExplainEntry {
  item: string;
  kind: ExplainKind;
  source: CapabilitySource;
  status: ExplainStatus;
  reason: string;
}
type NoteFn = (item: string, kind: ExplainKind, source: CapabilitySource, reason: string) => void;
export interface ExplainLog {
  entries: ExplainEntry[];
  granted: NoteFn;
  deferred: NoteFn;
  disabled: NoteFn;
  misconfigured: NoteFn;
  droppedByMode: NoteFn;
  deniedByUniverse: NoteFn;
  deniedByPermission: NoteFn;
  overrodeHost: NoteFn;
}
export function createExplainLog(): ExplainLog {
  const entries: ExplainEntry[] = [];
  const note =
    (status: ExplainStatus): NoteFn =>
    (item, kind, source, reason) => {
      entries.push({ item, kind, source, status, reason });
    };
  return {
    entries,
    granted: note('granted'),
    deferred: note('deferred'),
    disabled: note('disabled'),
    misconfigured: note('misconfigured'),
    droppedByMode: note('dropped-by-mode'),
    deniedByUniverse: note('denied-by-universe'),
    deniedByPermission: note('denied-by-permission'),
    overrodeHost: note('overrode-host'),
  };
}
export function isOn(assignment: PackAssignment | null | undefined): boolean {
  return assignment !== undefined && assignment !== null && assignment !== false;
}
export function overrideOf(assignment: PackAssignment | null | undefined): PackOverride {
  if (typeof assignment === 'object' && assignment !== null) {
    return assignment;
  }
  return {};
}
export function packNameOf(source: CapabilitySource): string | undefined {
  return source.startsWith(PACK_PREFIX) ? source.slice(PACK_PREFIX.length) : undefined;
}
export function isOverrideDisabledReason(reason: string): boolean {
  return (
    reason.includes('disabledTools override') ||
    (reason.startsWith('mode:') && reason.includes('disabledTools'))
  );
}
export function toolExplainOf(
  entries: readonly ExplainEntry[],
  item: string,
): ExplainEntry | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry !== undefined && entry.kind === 'tool' && entry.item === item) {
      return entry;
    }
  }
  return undefined;
}
export const INTERACTIVE_HIDDEN_REASON =
  'interactive tool: this run has no user to answer; the parent must provide the input or do it itself';
export function deniedOpReason(op: string): string {
  return `operation "${op}" is denied for this run; a spawn grant cannot lift a deny, the parent/user config must change`;
}
