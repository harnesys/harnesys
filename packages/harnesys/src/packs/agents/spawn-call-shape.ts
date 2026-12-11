import { parseSpawnBudget, parseSpawnPermissions } from '../../application/graph-spawn.ts';
import { SPAWN_ITEM_LIMIT } from '../../constants.ts';
import { AgentWorkspaceInputSchema } from '../../ports/sources.ts';

const INPUT_SHAPE_ERROR = 'input must be a string or { messages: [{ role, content }] }';

function messageShapeError(message: unknown, index: number): string | null {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return `input.messages[${index}] must be an object`;
  }
  const msg = message as { role?: unknown; content?: unknown };
  if (typeof msg.role !== 'string' || !msg.role) {
    return `input.messages[${index}].role must be a non-empty string`;
  }
  if (typeof msg.content !== 'string' || !msg.content.trim()) {
    return `input.messages[${index}].content must be a non-empty string`;
  }
  return null;
}

function messagesShapeError(messages: unknown[]): string | null {
  for (const [index, message] of messages.entries()) {
    const error = messageShapeError(message, index);
    if (error !== null) {
      return error;
    }
  }
  return null;
}

function childInputShapeError(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.trim() === '' ? 'input must not be empty' : null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return INPUT_SHAPE_ERROR;
  }
  const rec = value as {
    messages?: unknown;
    text?: unknown;
  };
  if (typeof rec.text === 'string') {
    return rec.text.trim() === '' ? 'input.text must not be empty' : null;
  }
  if (!Array.isArray(rec.messages) || rec.messages.length === 0) {
    return INPUT_SHAPE_ERROR;
  }
  return messagesShapeError(rec.messages);
}

interface SpawnCallRecord {
  agentId?: unknown;
  budget?: unknown;
  input?: unknown;
  permissions?: unknown;
  workspace?: unknown;
  sourceIds?: unknown;
  sourcePaths?: unknown;
  sourceLevels?: unknown;
}

function spawnBudgetError(raw: unknown, idx: number): string | null {
  const parsed = parseSpawnBudget(raw);
  if (parsed.error !== undefined) {
    return `calls[${idx}].${parsed.error}`;
  }
  if (parsed.budget !== undefined) {
    return null;
  }
  return `calls[${idx}].budget is required (maxSteps/maxTokens/deadlineMs, at least one): children never inherit and never divide the parent's budget, so every child run must be capped explicitly — an uncapped child could outlive the delegation`;
}

function spawnWorkspaceShapeError(raw: unknown, idx: number): string | null {
  if (raw === undefined) {
    return `calls[${idx}].workspace is required: pass { kind: "source"|"worktree"|"folder", path } with the absolute child run path (spawn_workspace_required)`;
  }
  const parsed = AgentWorkspaceInputSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const at = issue === undefined ? '' : `${issue.path.join('.')}: ${issue.message}`;
    return `calls[${idx}].workspace is invalid${at === '' ? '' : ` (${at})`} (spawn_workspace_invalid)`;
  }
  if (parsed.data.kind === 'inherit' || parsed.data.kind === 'thread') {
    return `calls[${idx}].workspace must be an explicit path ({ kind: "source"|"worktree"|"folder", path }); inherited and thread locations are not accepted (spawn_workspace_required)`;
  }
  return null;
}

function sourcePathsShapeError(raw: unknown, idx: number): string | null {
  if (raw === undefined) {
    return null;
  }
  if (!Array.isArray(raw)) {
    return `calls[${idx}].sourcePaths must be an array (spawn_sources_invalid)`;
  }
  for (const path of raw) {
    if (typeof path !== 'string' || !path.startsWith('/')) {
      return `calls[${idx}].sourcePaths must contain absolute paths (spawn_sources_invalid)`;
    }
  }
  return null;
}

function sourceLevelsShapeError(raw: unknown, idx: number): string | null {
  if (raw === undefined) {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return `calls[${idx}].sourceLevels must be an object keyed by absolute path (spawn_source_levels_invalid)`;
  }
  for (const [path, level] of Object.entries(raw)) {
    if (!path.startsWith('/') || (level !== 'read' && level !== 'edit')) {
      return `calls[${idx}].sourceLevels.${path || '<empty>'} must be read|edit keyed by an absolute path (spawn_source_levels_invalid)`;
    }
  }
  return null;
}

function spawnSourcesShapeError(rec: SpawnCallRecord | null, idx: number): string | null {
  if (rec?.sourceIds !== undefined) {
    return `calls[${idx}].sourceIds is no longer accepted: pass sourcePaths (absolute source roots) instead (spawn_sources_invalid)`;
  }
  const pathsError = sourcePathsShapeError(rec?.sourcePaths, idx);
  if (pathsError !== null) {
    return pathsError;
  }
  return sourceLevelsShapeError(rec?.sourceLevels, idx);
}

function spawnCallShapeError(calls: unknown[], idx: number): string | null {
  const item = calls[idx];
  const rec = item && typeof item === 'object' ? (item as SpawnCallRecord) : null;
  const agentId = rec?.agentId;
  if (typeof agentId !== 'string' || !agentId) {
    return `calls[${idx}].agentId must be a non-empty string`;
  }
  const inputError = childInputShapeError(rec?.input);
  if (inputError !== null) {
    return `calls[${idx}].${inputError}`;
  }
  const budgetError = spawnBudgetError(rec?.budget, idx);
  if (budgetError !== null) {
    return budgetError;
  }
  const parsedPermissions = parseSpawnPermissions(rec?.permissions);
  if (parsedPermissions.error !== undefined) {
    return `calls[${idx}].${parsedPermissions.error}`;
  }
  const workspaceError = spawnWorkspaceShapeError(rec?.workspace, idx);
  if (workspaceError !== null) {
    return workspaceError;
  }
  return spawnSourcesShapeError(rec, idx);
}

export function spawnCallsShapeError(calls: unknown[]): string | null {
  for (let idx = 0; idx < calls.length; idx += 1) {
    const error = spawnCallShapeError(calls, idx);
    if (error !== null) {
      return error;
    }
  }
  return null;
}

export function spawnCallsCountError(count: number): string | null {
  if (count === 0) {
    return 'no spawn calls provided';
  }
  if (count > SPAWN_ITEM_LIMIT) {
    return `calls exceed limit ${SPAWN_ITEM_LIMIT}`;
  }
  return null;
}

export function parsedCalls(raw: unknown): { calls: unknown[] } | { error: string } {
  if (raw === undefined) {
    return { error: 'calls is required' };
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        return { error: 'calls must be an array of call objects' };
      }
      return { calls: parsed };
    } catch {
      return { error: 'calls must be an array of call objects (the string is not valid JSON)' };
    }
  }
  if (!Array.isArray(raw)) {
    return { error: 'calls must be an array of call objects' };
  }
  return { calls: raw };
}
