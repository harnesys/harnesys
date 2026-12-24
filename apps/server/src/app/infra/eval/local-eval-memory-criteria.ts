import type { EvalCriterion, EvalJsonValue, SemanticScope } from '@harnesys/contracts';
import type {
  EvalMemoryFact,
  EvalMemorySnapshot,
  EvalMemoryTurnSnapshot,
} from '../../domain/eval/eval-grader.port.ts';

export type EvalMemoryCriterion = Extract<
  EvalCriterion,
  { kind: 'memory_has' | 'memory_absent' | 'memory_count' }
>;

export interface EvalMemoryCriterionOutcome {
  passed: boolean | null;
  rationale: string;
  evidence: EvalJsonValue;
}

interface MemorySelector {
  key?: string;
  textContains?: string;
  scope?: SemanticScope;
}

type SelectedMemory =
  | {
      ok: true;
      facts: readonly EvalMemoryFact[];
      capturedAt: string;
      afterTurn: number | null;
    }
  | { ok: false; rationale: string };

function selectMemorySnapshot(
  snapshot: EvalMemorySnapshot | null | undefined,
  afterTurn: number | undefined,
): SelectedMemory {
  if (snapshot === undefined || snapshot === null) {
    return { ok: false, rationale: 'memory_snapshot_missing' };
  }
  if (afterTurn === undefined) {
    return {
      ok: true,
      facts: snapshot.facts,
      capturedAt: snapshot.capturedAt,
      afterTurn: null,
    };
  }
  const turnSnapshot: EvalMemoryTurnSnapshot | undefined = snapshot.turnSnapshots?.find(
    (item) => item.afterTurn === afterTurn,
  );
  if (turnSnapshot === undefined) {
    return { ok: false, rationale: 'memory_turn_snapshot_missing' };
  }
  return {
    ok: true,
    facts: turnSnapshot.facts,
    capturedAt: snapshot.capturedAt,
    afterTurn,
  };
}

function matchesSelector(fact: EvalMemoryFact, selector: MemorySelector): boolean {
  if (selector.key !== undefined && fact.key !== selector.key) {
    return false;
  }
  if (selector.scope !== undefined && fact.scope !== selector.scope) {
    return false;
  }
  if (selector.textContains !== undefined) {
    const needle = selector.textContains.toLowerCase();
    if (!fact.text.toLowerCase().includes(needle)) {
      return false;
    }
  }
  return true;
}

function filterEvidence(selector: MemorySelector): EvalJsonValue {
  return {
    key: selector.key ?? null,
    textContains: selector.textContains ?? null,
    scope: selector.scope ?? null,
  };
}

function factEvidence(fact: EvalMemoryFact): EvalJsonValue {
  return {
    key: fact.key ?? null,
    text: fact.text,
    scope: fact.scope,
  };
}

function missingEvidence(criterion: EvalMemoryCriterion, rationale: string): EvalJsonValue {
  return {
    reason: rationale,
    filters: filterEvidence(criterion),
    afterTurn: criterion.afterTurn ?? null,
  };
}

function countPassed(count: number, op: 'eq' | 'gte' | 'lte', value: number): boolean {
  if (op === 'eq') {
    return count === value;
  }
  if (op === 'gte') {
    return count >= value;
  }
  return count <= value;
}

function memoryHasOutcome(
  criterion: Extract<EvalMemoryCriterion, { kind: 'memory_has' }>,
  matched: EvalJsonValue[],
  baseEvidence: Record<string, EvalJsonValue>,
): EvalMemoryCriterionOutcome {
  const matchedCount = matched.length;
  const requiredCount = criterion.atLeast ?? 1;
  const passed = matchedCount >= requiredCount;
  let rationale: string;
  if (passed) {
    rationale = requiredCount > 1 ? 'memory_has_at_least' : 'memory_has_match';
  } else {
    rationale = matchedCount === 0 ? 'memory_has_no_match' : 'memory_has_below_minimum';
  }
  return {
    passed,
    rationale,
    evidence: {
      ...baseEvidence,
      reason: rationale,
      requiredCount,
    },
  };
}

function evaluatedMemoryOutcome(
  criterion: EvalMemoryCriterion,
  selected: Extract<SelectedMemory, { ok: true }>,
  matched: EvalJsonValue[],
): EvalMemoryCriterionOutcome {
  const baseEvidence: Record<string, EvalJsonValue> = {
    capturedAt: selected.capturedAt,
    afterTurn: selected.afterTurn,
    filters: filterEvidence(criterion),
    matchedCount: matched.length,
    matchedFacts: matched,
  };
  if (criterion.kind === 'memory_has') {
    return memoryHasOutcome(criterion, matched, baseEvidence);
  }
  if (criterion.kind === 'memory_absent') {
    const passed = matched.length === 0;
    const rationale = passed ? 'memory_absent' : 'memory_present_forbidden';
    return {
      passed,
      rationale,
      evidence: {
        ...baseEvidence,
        reason: rationale,
      },
    };
  }
  const passed = countPassed(matched.length, criterion.op, criterion.value);
  const rationale = passed ? 'memory_count_satisfied' : 'memory_count_unsatisfied';
  return {
    passed,
    rationale,
    evidence: {
      ...baseEvidence,
      reason: rationale,
      op: criterion.op,
      expectedCount: criterion.value,
    },
  };
}

export function evaluateMemoryCriterion(
  criterion: EvalMemoryCriterion,
  snapshot: EvalMemorySnapshot | null | undefined,
): EvalMemoryCriterionOutcome {
  const selected = selectMemorySnapshot(snapshot, criterion.afterTurn);
  if (!selected.ok) {
    return {
      passed: null,
      rationale: selected.rationale,
      evidence: missingEvidence(criterion, selected.rationale),
    };
  }
  const matched = selected.facts
    .filter((fact) => matchesSelector(fact, criterion))
    .map(factEvidence);
  return evaluatedMemoryOutcome(criterion, selected, matched);
}
