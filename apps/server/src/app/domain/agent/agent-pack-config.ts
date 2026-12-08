import type { AgentPacks, PackAssignment, PackConfigIssue, ToolExposure } from 'harnesys';
import { canonicalToolNames, normalizePackAssignment, packValueIssues } from 'harnesys';

const PACK_CONFIG_KEYS = ['capabilitiesJson', 'packs', 'capabilities'] as const;
const DEFAULT_PACKS: readonly string[] = ['core', 'files', 'shell'];

export type { PackConfigIssue } from 'harnesys';

export interface AgentPackDeclarations {
  packs: AgentPacks;
  declarations: Record<string, PackAssignment | null>;
  explicit: boolean;
  issues: PackConfigIssue[];
}

function defaultDeclarations(): AgentPackDeclarations {
  const declarations: Record<string, PackAssignment | null> = {};
  const packs: AgentPacks = {};
  for (const name of DEFAULT_PACKS) {
    declarations[name] = true;
    packs[name] = {};
  }
  return { packs, declarations, explicit: false, issues: [] };
}

function emptyDeclarations(issues: PackConfigIssue[] = []): AgentPackDeclarations {
  return { packs: {}, declarations: {}, explicit: true, issues };
}

function rawPackValue(config: Record<string, unknown>): unknown {
  for (const key of PACK_CONFIG_KEYS) {
    const value = config[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issueText(issue: PackConfigIssue): string {
  const target = issue.pack === null ? 'packs config' : `packs.${issue.pack}`;
  return `${target}: ${issue.reason}`;
}

function parseDeclarations(raw: Record<string, unknown>): AgentPackDeclarations {
  const declarations: Record<string, PackAssignment | null> = {};
  const packs: AgentPacks = {};
  const issues: PackConfigIssue[] = [];
  for (const [name, value] of Object.entries(raw)) {
    if (value === false || value === null) {
      declarations[name] = value;
      continue;
    }
    const valueIssue = packValueIssues(value, { allowNull: true })[0];
    if (valueIssue !== undefined) {
      const field = valueIssue.field === '' ? '' : `${valueIssue.field} `;
      issues.push({ pack: name, reason: `${field}${valueIssue.requirement}` });
      declarations[name] = null;
      continue;
    }
    const assignment = normalizePackAssignment(value as PackAssignment);
    declarations[name] = assignment;
    packs[name] = assignment;
  }
  return { packs, declarations, explicit: true, issues };
}

/**
 * Marker semantics:
 * - `capabilitiesExplicit === true` is authoritative: empty and all-off maps stay empty.
 * - Without the marker, an empty or all-off map falls back to legacy defaults
 *   (`core`, `files`, `shell`), while a map with at least one enabled pack is used as-is.
 * - Invalid values stay disabled and are reported through `issues`/`onWarning`.
 */
export function agentPackDeclarations(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): AgentPackDeclarations {
  const raw = rawPackValue(config);
  const markedExplicit = config.capabilitiesExplicit === true;
  if (raw === undefined) {
    return markedExplicit ? emptyDeclarations() : defaultDeclarations();
  }
  if (!isPlainObject(raw)) {
    const issue: PackConfigIssue = { pack: null, reason: 'must be an object; ignored' };
    onWarning?.(issueText(issue));
    return emptyDeclarations([issue]);
  }
  const parsed = parseDeclarations(raw);
  for (const issue of parsed.issues) {
    onWarning?.(issueText(issue));
  }
  if (markedExplicit || parsed.issues.length > 0) {
    return parsed;
  }
  if (Object.keys(parsed.packs).length === 0) {
    return defaultDeclarations();
  }
  return parsed;
}

export function hasExplicitPackDeclarations(config: Record<string, unknown>): boolean {
  return agentPackDeclarations(config).explicit;
}

export function packsFromConfig(config: Record<string, unknown>): AgentPacks {
  return agentPackDeclarations(config).packs;
}

export function toolsFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): string[] | undefined {
  const raw = config.toolsJson !== undefined ? config.toolsJson : config.tools;
  if (raw === undefined) {
    return undefined;
  }
  const parsed = canonicalToolNames(raw);
  if ('error' in parsed) {
    onWarning?.(`tools config ignored: ${parsed.error}`);
    return [];
  }
  return parsed.tools;
}

export interface ParsedExposureMap {
  exposure: Record<string, ToolExposure>;
  invalid: string[];
}

export function parseExposureMap(raw: unknown): ParsedExposureMap {
  const exposure: Record<string, ToolExposure> = {};
  const invalid: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { exposure, invalid };
  }
  for (const [name, value] of Object.entries(raw)) {
    if (value === 'direct' || value === 'deferred') {
      exposure[name] = value;
      continue;
    }
    invalid.push(name);
  }
  return { exposure, invalid };
}
