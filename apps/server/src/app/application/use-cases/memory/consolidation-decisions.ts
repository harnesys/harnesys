import type { SemanticScope, SessionEvent } from 'harnesys';

export interface MemoryCandidate {
  text: string;
  scope: SemanticScope;
  key?: string;
  importance: number;
  confidence?: number;
}

export type ConsolidationAction = 'add' | 'update' | 'noop' | 'supersede';

export interface ConsolidationDecision {
  index: number;
  action: ConsolidationAction;
  text?: string;
  importance?: number;
  existingId?: string;
  confidence?: number;
}

export function filterCandidatesByConfidence(
  candidates: MemoryCandidate[],
  minConfidence: number,
): MemoryCandidate[] {
  if (minConfidence <= 0) {
    return candidates;
  }
  return candidates.filter(
    (candidate) => candidate.confidence === undefined || candidate.confidence >= minConfidence,
  );
}

export function applyConfidenceThreshold(
  decisions: ConsolidationDecision[],
  minConfidence: number,
): ConsolidationDecision[] {
  if (minConfidence <= 0) {
    return decisions;
  }
  return decisions.map((decision) =>
    decision.confidence !== undefined && decision.confidence < minConfidence
      ? { index: decision.index, action: 'noop' }
      : decision,
  );
}

export function parseConsolidationVerdict(
  raw: string,
  candidates: MemoryCandidate[],
): ConsolidationDecision[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!hasDecisions(parsed)) {
    return [];
  }
  const decisions: ConsolidationDecision[] = [];
  for (const entry of parsed.decisions) {
    const decision = decisionOf(entry, candidates);
    if (decision !== undefined) {
      decisions.push(decision);
    }
  }
  return decisions;
}

function hasDecisions(parsed: unknown): parsed is { decisions: unknown[] } {
  return (
    typeof parsed === 'object' &&
    parsed !== null &&
    'decisions' in parsed &&
    Array.isArray((parsed as { decisions: unknown }).decisions)
  );
}

const ACTIONS: ConsolidationAction[] = ['add', 'update', 'noop', 'supersede'];

function decisionOf(
  entry: unknown,
  candidates: MemoryCandidate[],
): ConsolidationDecision | undefined {
  if (typeof entry !== 'object' || entry === null) {
    return undefined;
  }
  const row = entry as Record<string, unknown>;
  const index = row.index;
  if (typeof index !== 'number' || index < 0 || index >= candidates.length) {
    return undefined;
  }
  const action = typeof row.action === 'string' ? row.action.trim().toLowerCase() : '';
  if (!ACTIONS.includes(action as ConsolidationAction)) {
    return undefined;
  }
  return shapedDecisionOf(index, action as ConsolidationAction, row);
}

function shapedDecisionOf(
  index: number,
  action: ConsolidationAction,
  row: Record<string, unknown>,
): ConsolidationDecision | undefined {
  const decision: ConsolidationDecision = { index, action };
  if (typeof row.text === 'string' && row.text.length > 0) {
    decision.text = row.text;
  }
  if (typeof row.importance === 'number') {
    decision.importance = Math.min(10, Math.max(0, Math.round(row.importance)));
  } else if (action === 'add') {
    decision.importance = 5;
  }
  if (typeof row.confidence === 'number' && Number.isFinite(row.confidence)) {
    decision.confidence = Math.min(1, Math.max(0, row.confidence));
  }
  if (action === 'update' || action === 'supersede') {
    if (decision.text === undefined || typeof row.existingId !== 'string') {
      return undefined;
    }
    if (row.existingId.length === 0) {
      return undefined;
    }
    decision.existingId = row.existingId;
  }
  return decision;
}

export interface EventCursor {
  lastRunId: string;
  lastSeq: number;
}

export function pendingEventsOf(
  threadEvents: SessionEvent[],
  cursor: EventCursor | undefined,
): SessionEvent[] {
  if (cursor === undefined) {
    return threadEvents.filter(isConsolidationInput);
  }
  const cursorIndex = threadEvents.findIndex(
    (event) => event.runId === cursor.lastRunId && event.seq === cursor.lastSeq,
  );
  if (cursorIndex === -1) {
    return threadEvents.filter(isConsolidationInput);
  }
  return threadEvents.slice(cursorIndex + 1).filter(isConsolidationInput);
}

export function isConsolidationInput(event: SessionEvent): boolean {
  if (event.type === 'user' || event.type === 'compaction') {
    return true;
  }
  return event.type === 'tool' && (event.phase === 'completed' || event.phase === 'requested');
}
