import type { PackAvailability } from '../domain/pack.ts';
import type { ModeSource } from '../ports/agents-catalog.ts';
import type { ToolDefinition, ToolState } from '../ports/tools.ts';
import { isOverrideDisabledReason, PACK_PREFIX } from './capability-explain.ts';
import { resolveToolAlias } from './tool-aliases.ts';
import { nearestToolNames } from './tool-name-suggest.ts';

export const CORE_SERVICE_TOOLS: readonly string[] = [
  'load_tools',
  'load_skill',
  'skills_list',
  'Skill',
];
export const MODE_DISCOVERY_TOOLS: readonly string[] = ['modes_list'];
export type ModeBindingSource = 'run' | Exclude<ModeSource, 'none'>;
const HOST_RUN_CONTEXT_TOOLS: readonly string[] = ['threads_history'];
const CORE_PACK_TOOL_NAMES: readonly string[] = ['ask_user', 'map', 'wait', 'my_inbox'];

export type ToolAvailability =
  | 'available'
  | 'deferred'
  | 'owner-disabled'
  | 'not-granted'
  | 'runtime-unavailable'
  | 'permission-denied'
  | 'misconfigured';
export type SkillAvailability =
  | 'available'
  | 'installed-not-granted'
  | 'owner-disabled'
  | 'not-granted'
  | 'runtime-unavailable'
  | 'misconfigured';
export interface CapabilityBoundaries {
  packs: ReadonlyMap<string, PackAvailability>;
  tools: ReadonlyMap<string, ToolAvailability>;
  skills: ReadonlyMap<string, SkillAvailability>;
  toolReasons?: ReadonlyMap<string, string>;
  modeSource?: ModeBindingSource;
}

function isCorePackSource(source: string | undefined): boolean {
  return source === `${PACK_PREFIX}core`;
}

export function isCorePackToolName(name: string): boolean {
  return CORE_PACK_TOOL_NAMES.includes(name);
}

export function isAutoGrantedService(name: string, source: string | undefined): boolean {
  if (CORE_SERVICE_TOOLS.includes(name)) {
    return true;
  }
  return HOST_RUN_CONTEXT_TOOLS.includes(name) && (source === undefined || source === 'host');
}

export function isToolAllowlistExempt(
  name: string,
  source: string | undefined,
  corePackOn: boolean,
): boolean {
  return isAutoGrantedService(name, source) || (corePackOn && isCorePackSource(source));
}

export function isModeDiscoveryTool(name: string): boolean {
  return MODE_DISCOVERY_TOOLS.includes(resolveToolAlias(name));
}

export function toolAllowlistOf(tools: readonly string[]): ReadonlySet<string> {
  const allowed = new Set<string>();
  for (const name of tools) {
    allowed.add(name);
    allowed.add(resolveToolAlias(name));
  }
  return allowed;
}

export function isToolAllowed(allowed: ReadonlySet<string>, name: string): boolean {
  return allowed.has(name) || allowed.has(resolveToolAlias(name));
}

export function toolAvailabilityOf(
  boundaries: CapabilityBoundaries | undefined,
  name: string,
): ToolAvailability | undefined {
  if (boundaries === undefined) {
    return undefined;
  }
  return boundaries.tools.get(name) ?? boundaries.tools.get(resolveToolAlias(name));
}

const TOOL_AVAILABILITY_STATES: Record<ToolAvailability, ToolState> = {
  available: 'available',
  deferred: 'granted-deferred',
  'owner-disabled': 'owner-disabled',
  'not-granted': 'not-granted',
  'permission-denied': 'permission-denied',
  'runtime-unavailable': 'runtime-unavailable',
  misconfigured: 'misconfigured',
};

export interface BoundaryExplainFields {
  status: string;
  reason?: string;
  source?: string;
}

export function toolStateOfExplain(explain?: BoundaryExplainFields): ToolState | undefined {
  if (
    explain?.status === 'disabled' &&
    explain.reason !== undefined &&
    isOverrideDisabledReason(explain.reason)
  ) {
    return 'denied(override)';
  }
  if (explain?.status === 'denied-by-universe' && explain.source?.startsWith('mcp:')) {
    return 'mcp-unavailable';
  }
  return undefined;
}

export function toolStateOfBoundary(
  availability: ToolAvailability,
  explain?: BoundaryExplainFields,
): ToolState {
  return toolStateOfExplain(explain) ?? TOOL_AVAILABILITY_STATES[availability];
}

export function packAvailabilityReason(pack: string, availability: PackAvailability): string {
  switch (availability) {
    case 'enabled':
      return `pack "${pack}" is enabled`;
    case 'owner-disabled':
      return `pack "${pack}" is owner-disabled by an intentional owner decision; ask the owner to enable it`;
    case 'not-granted':
      return `pack "${pack}" is not granted to this agent; ask the owner to grant it (it is not disabled)`;
    case 'runtime-unavailable':
      return `pack "${pack}" is granted but unavailable at runtime: the host/fleet does not provide it; move the agent or remove the pack`;
    case 'misconfigured':
      return `pack "${pack}" has an invalid configuration value; fix the pack value in the project UI`;
  }
}

export const TOOLS_ALLOWLIST_REASON = 'agent tools allowlist';
export const DISALLOWED_TOOLS_REASON = 'agent disallowedTools';
export const COLLISION_REASON_PREFIX = 'collides with ';
const AGENT_WITHHELD_TOOL_REASON =
  'not available for this agent; ask the owner if the task needs it';

export function toolAvailabilityReason(availability: ToolAvailability): string {
  switch (availability) {
    case 'available':
      return 'available';
    case 'deferred':
      return 'deferred: call load_tools with the exact name before calling it';
    case 'owner-disabled':
    case 'not-granted':
      return AGENT_WITHHELD_TOOL_REASON;
    case 'runtime-unavailable':
      return 'unavailable at runtime: the host/fleet does not provide it';
    case 'permission-denied':
      return 'denied by the permission policy for this run; do not retry or work around it';
    case 'misconfigured':
      return 'not available for this agent; its configuration value is invalid, the owner must fix it in the project UI';
  }
}

export function toolWithheldCause(
  boundaries: CapabilityBoundaries | undefined,
  name: string,
): string | undefined {
  const reasons = boundaries?.toolReasons;
  if (reasons === undefined) {
    return undefined;
  }
  return reasons.get(name) ?? reasons.get(resolveToolAlias(name));
}

function modeUnavailableText(cause: string, source: ModeBindingSource | undefined): string {
  const scoped = cause.slice('mode:'.length);
  const space = scoped.indexOf(' ');
  const modeId = space === -1 ? scoped : scoped.slice(0, space);
  return `excluded by mode "${modeId}": ${modeRouteText(source)} — the new toolset applies from the next run`;
}

function modeRouteText(source: ModeBindingSource | undefined): string {
  switch (source) {
    case 'thread':
      return 'this thread binds the mode; switch it with modes action "switch" (owner approval)';
    case 'agent-default':
      return 'it is your stored default; change it with agent_change_set';
    case 'run':
      return 'this run was started with it; change the mode on the automation or request that starts the next run';
    case undefined:
      return 'switch this thread with modes action "switch" (owner approval) or change your stored default with agent_change_set';
  }
}

export function toolUnavailableReason(
  _name: string,
  availability: ToolAvailability,
  cause?: string,
  modeSource?: ModeBindingSource,
): string {
  if (cause === undefined) {
    return toolAvailabilityReason(availability);
  }
  if (cause.startsWith('mode:')) {
    return modeUnavailableText(cause, modeSource);
  }
  if (cause === TOOLS_ALLOWLIST_REASON) {
    return AGENT_WITHHELD_TOOL_REASON;
  }
  if (cause === DISALLOWED_TOOLS_REASON) {
    return "excluded by the agent's disallowedTools list; the owner added it there";
  }
  if (cause.startsWith(COLLISION_REASON_PREFIX)) {
    const other = cause.slice(COLLISION_REASON_PREFIX.length);
    return other.length > 0 && !/\s/.test(other)
      ? `not registered: it collides with another tool (${other})`
      : 'not registered: it collides with another tool';
  }
  if (cause.includes('disabledTools override')) {
    return 'excluded by a disabledTools override in its pack: a deliberate owner decision; ask the owner to remove the name from disabledTools';
  }
  return toolAvailabilityReason(availability);
}

export function unavailableToolText(
  name: string,
  boundaries: CapabilityBoundaries | undefined,
  registry: ReadonlyMap<string, ToolDefinition>,
): string {
  const availability = toolAvailabilityOf(boundaries, name);
  if (availability !== undefined && availability !== 'available') {
    return unavailableToolMessage(
      name,
      availability,
      toolWithheldCause(boundaries, name),
      boundaries?.modeSource,
    );
  }
  const suggest = nearestToolNames(name, registry.keys());
  return suggest.length === 0
    ? `tool not found ${name}`
    : `tool not found ${name}; did you mean: ${suggest.join(', ')}?`;
}

function unavailableToolMessage(
  name: string,
  availability: ToolAvailability,
  cause?: string,
  modeSource?: ModeBindingSource,
): string {
  if (cause !== undefined) {
    const text = toolUnavailableReason(name, availability, cause, modeSource);
    if (text !== toolAvailabilityReason(availability)) {
      return `tool not found ${name}: ${text}. Do not report a bug, retry, or work around it.`;
    }
  }
  switch (availability) {
    case 'owner-disabled':
    case 'not-granted':
      return `tool not found ${name}: it is not available for this agent; ask the owner if the task needs it. Do not report a bug, retry, or work around it.`;
    case 'runtime-unavailable':
      return `tool not found ${name}: it is unavailable at runtime because the host/fleet does not provide it. Do not report a bug, retry, or work around it.`;
    case 'permission-denied':
      return `tool not found ${name}: the permission policy denies it for this run. Do not retry or work around it; the owner or user must change the policy.`;
    case 'deferred':
      return `tool not found ${name}: it is deferred, not missing. Call load_tools with the exact name first, then call it.`;
    case 'misconfigured':
      return `tool not found ${name}: its configuration value is invalid. Ask the owner to correct it in the project UI; do not retry or work around it.`;
    case 'available':
      return `tool not found ${name}`;
  }
}

export interface UnavailableSkill {
  code: string;
  message: string;
}

export function unavailableSkill(
  name: string,
  boundaries: CapabilityBoundaries | undefined,
): UnavailableSkill | null {
  const availability = boundaries?.skills.get(name);
  switch (availability) {
    case undefined:
    case 'available':
      return null;
    case 'installed-not-granted':
      return {
        code: 'SKILL_NOT_ENABLED',
        message: `skill "${name}" is installed but not enabled for this agent; add it to the agent skills list`,
      };
    case 'owner-disabled':
      return {
        code: 'SKILL_OWNER_DISABLED',
        message: `skill "${name}" is not available for this agent; ask the owner if the task needs it. Do not report a bug, retry, or work around it.`,
      };
    case 'not-granted':
      return {
        code: 'SKILL_NOT_GRANTED',
        message: `skill "${name}" is not available for this agent; ask the owner if the task needs it. It is not disabled.`,
      };
    case 'runtime-unavailable':
      return {
        code: 'SKILL_RUNTIME_UNAVAILABLE',
        message: `skill "${name}" is unavailable at runtime because the host/fleet does not provide it. Do not report a bug, retry, or work around it.`,
      };
    case 'misconfigured':
      return {
        code: 'SKILL_MISCONFIGURED',
        message: `skill "${name}" has an invalid configuration value; ask the owner to correct it in the project UI. Do not report a bug, retry, or work around it.`,
      };
  }
}
