import type {
  TeamBootstrapBody,
  TeamBootstrapUnitInput,
  TeamBootstrapUnitRef,
} from '@harnesys/contracts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';

export interface TeamBootstrapUnitIndex {
  newByKey: ReadonlyMap<string, TeamBootstrapUnitInput>;
  existingById: ReadonlyMap<string, DepartmentRecord>;
}

export function unitIndex(
  body: TeamBootstrapBody,
  existingUnits: readonly DepartmentRecord[],
): TeamBootstrapUnitIndex {
  return {
    newByKey: new Map(body.units.map((unit) => [unit.key, unit])),
    existingById: new Map(existingUnits.map((unit) => [unit.id, unit])),
  };
}

export function assertUnitRef(
  ref: TeamBootstrapUnitRef | undefined,
  field: string,
  index: TeamBootstrapUnitIndex,
): void {
  if (ref === undefined) {
    return;
  }
  if (ref.kind === 'new') {
    if (!index.newByKey.has(ref.key)) {
      throw new TeamValidationException(`${field} references unknown unit key "${ref.key}"`);
    }
    return;
  }
  if (!index.existingById.has(ref.departmentId)) {
    throw new TeamValidationException(
      `${field} references unknown existing unit ${ref.departmentId}`,
    );
  }
}

export function unitRefKey(ref: TeamBootstrapUnitRef): string {
  return ref.kind === 'new' ? `new:${ref.key}` : `existing:${ref.departmentId}`;
}
