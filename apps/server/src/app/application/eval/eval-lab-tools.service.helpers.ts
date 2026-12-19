import type { EvalBenchSnapshot, EvalExperimentOrigin } from '@harnesys/contracts';
import type { CapabilityScope } from 'harnesys';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function uuidOrNull(value: string | undefined): string | null {
  return value !== undefined && isUuid(value) ? value : null;
}

export function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EvalLabValidation(`${field}_required`);
  }
  return value;
}

export function variantIdsOfSnapshot(snapshot: EvalBenchSnapshot): string[] {
  const ids: string[] = [];
  for (const participant of snapshot.participants) {
    if (participant.target.kind === 'variant' && !ids.includes(participant.target.variantId)) {
      ids.push(participant.target.variantId);
    }
  }
  return ids.slice(0, 16);
}

export function plannedTrialsOf(snapshot: EvalBenchSnapshot): number {
  const cases = snapshot.bench.suite?.definition.cases.length ?? 1;
  return cases * snapshot.bench.repeatCount * snapshot.participants.length;
}

export function warningsOf(snapshot: EvalBenchSnapshot): string[] {
  return snapshot.bench.costCapUnverified ? ['cost_cap_unverified'] : [];
}

export function originOfScope(scope: CapabilityScope): EvalExperimentOrigin {
  return {
    kind: 'agent',
    agentId: uuidOrNull(scope.agentId),
    threadId: uuidOrNull(scope.threadId),
    runId: uuidOrNull(scope.runId),
  };
}

export function positiveIntInRange(
  value: unknown,
  field: string,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new EvalLabValidation(`${field}_out_of_range`, { min, max });
  }
  return value;
}
