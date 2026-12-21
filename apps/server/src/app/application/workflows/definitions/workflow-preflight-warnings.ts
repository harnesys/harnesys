import type { WorkflowPreflightWarning } from '@harnesys/contracts';

export function warningKey(warning: WorkflowPreflightWarning): string {
  return `${warning.code}\0${warning.nodeId ?? ''}\0${warning.message}`;
}

export function preflightWarning(
  code: string,
  message: string,
  nodeId?: string,
): WorkflowPreflightWarning {
  return nodeId === undefined
    ? { code, message, severity: 'error' }
    : { code, message, severity: 'error', nodeId };
}

export function dedupeWorkflowPreflightWarnings(
  warnings: readonly WorkflowPreflightWarning[],
): WorkflowPreflightWarning[] {
  const seen = new Set<string>();
  const deduped: WorkflowPreflightWarning[] = [];
  for (const warning of warnings) {
    const key = warningKey(warning);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(warning);
  }
  return deduped;
}
