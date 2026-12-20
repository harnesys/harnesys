import type { WorkflowAmendment, WorkflowRun, WorkflowSpec } from '@harnesys/contracts';

/** Picks the amendment currently applied to the run, falling back to the newest one. */
export function effectiveAmendmentForRun(
  run: Pick<WorkflowRun, 'currentAmendmentId'> | null,
  amendments: readonly WorkflowAmendment[],
): WorkflowAmendment | null {
  if (amendments.length === 0) {
    return null;
  }
  const currentId = run?.currentAmendmentId ?? null;
  if (currentId !== null) {
    return amendments.find((amendment) => amendment.id === currentId) ?? null;
  }
  const sorted = [...amendments].sort((left, right) => {
    const leftTime = Date.parse(left.createdAt);
    const rightTime = Date.parse(right.createdAt);
    return (Number.isNaN(leftTime) ? 0 : leftTime) - (Number.isNaN(rightTime) ? 0 : rightTime);
  });
  return sorted[sorted.length - 1] ?? null;
}

export function effectiveRunSpec(
  versionSpec: WorkflowSpec,
  run: Pick<WorkflowRun, 'currentAmendmentId'> | null,
  amendments: readonly WorkflowAmendment[],
): WorkflowSpec {
  const amendment = effectiveAmendmentForRun(run, amendments);
  return amendment === null ? versionSpec : amendment.derivedSpec;
}
