import type { WorkflowEstimate } from '@harnesys/contracts';

export function exactEstimate(value: number): WorkflowEstimate {
  return { kind: 'exact', value };
}

export function rangeEstimate(min: number, max: number | null): WorkflowEstimate {
  return { kind: 'range', min, max: max !== null && max < min ? min : max };
}

export function unknownEstimate(): WorkflowEstimate {
  return { kind: 'unknown' };
}

export function addEstimates(left: WorkflowEstimate, right: WorkflowEstimate): WorkflowEstimate {
  if (left.kind === 'exact' && right.kind === 'exact') {
    return exactEstimate(left.value + right.value);
  }
  if (left.kind === 'unknown' || right.kind === 'unknown') {
    return unknownEstimate();
  }
  const leftRange = left.kind === 'exact' ? { min: left.value, max: left.value } : left;
  const rightRange = right.kind === 'exact' ? { min: right.value, max: right.value } : right;
  return rangeEstimate(
    leftRange.min + rightRange.min,
    leftRange.max === null || rightRange.max === null ? null : leftRange.max + rightRange.max,
  );
}

export function multiplyEstimates(
  left: WorkflowEstimate,
  right: WorkflowEstimate,
): WorkflowEstimate {
  if (left.kind === 'exact' && right.kind === 'exact') {
    return exactEstimate(left.value * right.value);
  }
  if (left.kind === 'unknown' || right.kind === 'unknown') {
    return unknownEstimate();
  }
  const leftRange = left.kind === 'exact' ? { min: left.value, max: left.value } : left;
  const rightRange = right.kind === 'exact' ? { min: right.value, max: right.value } : right;
  const max =
    leftRange.max === null || rightRange.max === null ? null : leftRange.max * rightRange.max;
  return rangeEstimate(leftRange.min * rightRange.min, max);
}

export function maxValueOf(estimate: WorkflowEstimate): number | null {
  if (estimate.kind === 'unknown') {
    return null;
  }
  if (estimate.kind === 'exact') {
    return estimate.value;
  }
  return estimate.max;
}

export function minValueOf(estimate: WorkflowEstimate): number | null {
  if (estimate.kind === 'unknown') {
    return null;
  }
  if (estimate.kind === 'exact') {
    return estimate.value;
  }
  return estimate.min;
}
