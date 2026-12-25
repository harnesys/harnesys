import type {
  AgentCapabilityRegistryEntry,
  ExplainEntry,
  PackCatalogEntry,
  PackCatalogTool,
} from '@harnesys/contracts';
import type { PackAssignment } from 'harnesys';
import {
  isOn,
  isToolAllowed,
  isToolAllowlistExempt,
  overrideOf,
  packAvailabilityReason,
  resolveToolAlias,
  toolAllowlistOf,
} from 'harnesys';
import type { AgentPackDeclarations } from '../../domain/agent/agent-pack-config.ts';

interface PackEntryContext {
  explain: ExplainEntry[];
  registry: AgentCapabilityRegistryEntry[];
  pack: PackCatalogEntry;
  declarations: AgentPackDeclarations;
  requested: string[] | undefined;
  packIssues: ReadonlyMap<string, string>;
}

export function pushPackIssues(
  explain: ExplainEntry[],
  declarations: AgentPackDeclarations,
): Map<string, string> {
  const issues = new Map<string, string>();
  for (const issue of declarations.issues) {
    if (issue.pack !== null) {
      issues.set(issue.pack, issue.reason);
      continue;
    }
    explain.push({
      item: 'packs',
      kind: 'pack',
      source: 'agent',
      status: 'misconfigured',
      reason: `invalid pack configuration: ${issue.reason}`,
    });
  }
  return issues;
}

function pushUnavailablePack(context: PackEntryContext, source: string): boolean {
  const { explain, pack, declarations, packIssues } = context;
  const declaration = declarations.declarations[pack.name];
  if (declaration === undefined) {
    const reason = packAvailabilityReason(pack.name, 'not-granted');
    explain.push({ item: pack.name, kind: 'pack', source, status: 'denied-by-universe', reason });
    pushToolStatus(explain, pack, source, 'denied-by-universe', reason);
    return true;
  }
  if (isOn(declaration)) {
    return false;
  }
  const issue = packIssues.get(pack.name);
  if (issue !== undefined) {
    const reason = `invalid pack configuration: ${issue}`;
    explain.push({ item: pack.name, kind: 'pack', source, status: 'misconfigured', reason });
    pushToolStatus(explain, pack, source, 'misconfigured', reason);
    return true;
  }
  const reason = packAvailabilityReason(pack.name, 'owner-disabled');
  explain.push({ item: pack.name, kind: 'pack', source, status: 'disabled', reason });
  pushToolStatus(explain, pack, source, 'disabled', reason);
  return true;
}

export function pushPackEntries(context: PackEntryContext): void {
  const { pack, declarations, requested } = context;
  const source = `pack:${pack.name}`;
  if (pushUnavailablePack(context, source)) {
    return;
  }
  const declaration = declarations.declarations[pack.name];
  if (declaration === undefined) {
    return;
  }
  const override = overrideOf(declaration);
  const allowlist = requested === undefined ? undefined : toolAllowlistOf(requested);
  const coreOn = isOn(declarations.declarations.core);
  const disabledTools = new Set((override.disabledTools ?? []).map(resolveToolAlias));
  for (const tool of pack.tools) {
    pushPackToolEntries({
      ...context,
      source,
      override,
      allowlist,
      coreOn,
      disabledTools,
      tool,
    });
  }
}

interface PackToolEntryContext {
  explain: ExplainEntry[];
  registry: AgentCapabilityRegistryEntry[];
  source: string;
  override: ReturnType<typeof overrideOf>;
  allowlist: ReturnType<typeof toolAllowlistOf> | undefined;
  coreOn: boolean;
  disabledTools: ReadonlySet<string>;
  tool: PackCatalogTool;
}

function pushPackToolEntries(context: PackToolEntryContext): void {
  const { explain, registry, source, override, allowlist, coreOn, disabledTools, tool } = context;
  if (disabledTools.has(tool.name)) {
    explain.push({
      item: tool.name,
      kind: 'tool',
      source,
      status: 'disabled',
      reason: 'disabled in pack override',
    });
    return;
  }
  if (
    allowlist !== undefined &&
    !isToolAllowed(allowlist, tool.name) &&
    !isToolAllowlistExempt(tool.name, source, coreOn)
  ) {
    explain.push({
      item: tool.name,
      kind: 'tool',
      source,
      status: 'disabled',
      reason: 'not in agent tools allowlist',
    });
    return;
  }
  const exposure = override.exposure?.[tool.name] ?? 'direct';
  explain.push({
    item: tool.name,
    kind: 'tool',
    source,
    status: exposure === 'deferred' ? 'deferred' : 'granted',
    reason: exposure === 'deferred' ? 'agent pack exposure' : 'agent pack grant',
  });
  const entry: AgentCapabilityRegistryEntry = { name: tool.name, exposure, source };
  if (tool.defaultGate !== undefined) {
    entry.defaultGate = tool.defaultGate;
  }
  registry.push(entry);
}

function pushToolStatus(
  explain: ExplainEntry[],
  pack: PackCatalogEntry,
  source: string,
  status: 'disabled' | 'denied-by-universe' | 'misconfigured',
  reason: string,
): void {
  for (const tool of pack.tools) {
    explain.push({ item: tool.name, kind: 'tool', source, status, reason });
  }
}

export function pushUnregisteredPack(
  explain: ExplainEntry[],
  name: string,
  declaration: PackAssignment | null,
  issue: string | undefined,
): void {
  const ownerDisabled = !isOn(declaration);
  const source = `pack:${name}`;
  if (ownerDisabled && issue !== undefined) {
    explain.push({
      item: name,
      kind: 'pack',
      source,
      status: 'misconfigured',
      reason: `invalid pack configuration: ${issue}`,
    });
    return;
  }
  explain.push({
    item: name,
    kind: 'pack',
    source,
    status: ownerDisabled ? 'disabled' : 'denied-by-universe',
    reason: packAvailabilityReason(name, ownerDisabled ? 'owner-disabled' : 'runtime-unavailable'),
  });
}
