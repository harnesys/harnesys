import type { Department } from '@/entities/department';

export function departmentsById(departments: readonly Department[]): Map<string, Department> {
  return new Map(departments.map((department) => [department.id, department]));
}

export function sortedDepartments(departments: readonly Department[]): Department[] {
  return [...departments].sort((left, right) => left.name.localeCompare(right.name));
}

export function childrenByParent(
  departments: readonly Department[],
): Map<string | null, Department[]> {
  const grouped = new Map<string | null, Department[]>();
  for (const department of sortedDepartments(departments)) {
    const key = department.parentId;
    const list = grouped.get(key) ?? [];
    list.push(department);
    grouped.set(key, list);
  }
  return grouped;
}

export function descendantIds(
  departments: readonly Department[],
  departmentId: string,
): Set<string> {
  const children = childrenByParent(departments);
  const result = new Set<string>();
  const stack = [departmentId];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      continue;
    }
    for (const child of children.get(current) ?? []) {
      if (result.has(child.id)) {
        continue;
      }
      result.add(child.id);
      stack.push(child.id);
    }
  }
  return result;
}

export function leaderlessDepartments(departments: readonly Department[]): Department[] {
  return sortedDepartments(departments).filter(
    (department) => department.lead === null || department.lead.status !== 'active',
  );
}

export function departmentPath(
  departments: readonly Department[],
  departmentId: string,
): Department[] {
  const byId = departmentsById(departments);
  const path: Department[] = [];
  const visited = new Set<string>();
  let current = byId.get(departmentId) ?? null;
  while (current !== null && !visited.has(current.id)) {
    visited.add(current.id);
    path.unshift(current);
    current = current.parentId === null ? null : (byId.get(current.parentId) ?? null);
  }
  return path;
}

export function parentOptions(
  departments: readonly Department[],
  departmentId: string | null,
): Department[] {
  const sorted = sortedDepartments(departments);
  return departmentId === null ? sorted : sorted.filter((item) => item.id !== departmentId);
}

export function unitLabel(departments: readonly Department[], departmentId: string | null): string {
  if (!departmentId) {
    return 'No parent (root)';
  }
  const path = departmentPath(departments, departmentId);
  return path.map((department) => department.name).join(' / ');
}
