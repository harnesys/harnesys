import {
  parseSpawnBudget,
  parseSpawnPermissions,
  parseSpawnSourceIds,
  parseSpawnSourceLevels,
  parseSpawnWorkspace,
} from '../../application/graph-spawn.ts';
import { SPAWN_ITEM_LIMIT } from '../../constants.ts';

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
  sourceLevels?: unknown;
}
function errorOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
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
  const workspaceError = errorOf(() => parseSpawnWorkspace(rec?.workspace, `calls[${idx}]`));
  if (workspaceError !== null) {
    return workspaceError;
  }
  return errorOf(() => {
    const sourceIds = parseSpawnSourceIds(rec?.sourceIds, `calls[${idx}]`);
    parseSpawnSourceLevels(rec?.sourceLevels, sourceIds, `calls[${idx}]`);
  });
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
