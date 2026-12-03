import type { Department } from '@/entities/department';
import { ApiError } from '@/shared/api/client';
import { departmentsById } from './structure';

interface DepartmentErrorBody {
  errorCode?: unknown;
  details?: {
    departmentId?: unknown;
    parentId?: unknown;
    childCount?: unknown;
    maxDepth?: unknown;
  };
  message?: unknown;
}

function errorBody(error: unknown): DepartmentErrorBody | null {
  if (!(error instanceof ApiError) || !error.body || typeof error.body !== 'object') {
    return null;
  }
  return error.body as DepartmentErrorBody;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function departmentActionError(
  error: unknown,
  departments: readonly Department[],
  fallback: string,
): string {
  const body = errorBody(error);
  const message = error instanceof Error ? error.message : fallback;
  if (!body) {
    return message;
  }
  const byId = departmentsById(departments);
  const departmentId = text(body.details?.departmentId);
  const parentId = text(body.details?.parentId);
  const departmentName = departmentId ? (byId.get(departmentId)?.name ?? departmentId) : null;
  const parentName = parentId ? (byId.get(parentId)?.name ?? parentId) : null;
  if (body.errorCode === 'DEPARTMENT_CYCLE' && departmentName && parentName) {
    return `Cannot move “${departmentName}” under “${parentName}”: that would create a cycle.`;
  }
  if (body.errorCode === 'DEPARTMENT_DEPTH_EXCEEDED' && departmentName && parentName) {
    return `Cannot move “${departmentName}” under “${parentName}”: the unit tree cannot exceed ${String(body.details?.maxDepth ?? 20)} levels.`;
  }
  if (body.errorCode === 'DEPARTMENT_HAS_CHILDREN' && departmentName) {
    return `“${departmentName}” still has child units; move or delete them first.`;
  }
  return message;
}
