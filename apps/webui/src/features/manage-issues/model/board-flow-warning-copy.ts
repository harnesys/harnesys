import type { BoardFlowWarning } from '@harnesys/contracts';

export function warningTitle(warning: BoardFlowWarning): string {
  switch (warning.kind) {
    case 'global-edge':
      return 'Unscoped settle edge';
    case 'ambiguous-edge':
      return 'Ambiguous transition';
    case 'dead-end':
      return 'Dead end';
    case 'missing-executor':
      return 'No executor';
    case 'missing-outcome':
      return 'Uncovered outcome';
    case 'dead-ref':
      return 'Missing column';
    case 'conflicting-assign':
      return 'Conflicting assign rules';
    case 'unbounded-cycle':
      return 'Unbounded loop';
    case 'script-dead-ref':
      return 'Missing script step';
    case 'script-duplicate-step':
      return 'Duplicate script step';
    case 'script-missing-branch':
      return 'Missing script branch';
    case 'workflow-dead-ref':
      return 'Missing workflow step';
    case 'workflow-duplicate-step':
      return 'Duplicate workflow step';
    case 'workflow-missing-branch':
      return 'Missing workflow branch';
  }
}
