import type { WorkflowNodeType } from '@harnesys/contracts';
import { ScaleIcon } from 'lucide-react';
import type { WorkflowNodeAppearance } from '@/features/workflows/common';
import { workflowNodeAppearance } from '@/features/workflows/common';

/**
 * Safe appearance lookup for run surfaces. The shared node table is owned by UI-ED; if it does
 * not include a newer node type yet (decision), keep the run inspector/timeline alive instead of
 * throwing during render.
 */
const DECISION_APPEARANCE: WorkflowNodeAppearance = {
  label: 'Decision',
  icon: ScaleIcon,
  tint: 'steps',
  iconWrap:
    'bg-[color-mix(in_oklab,var(--sidebar-ring)_20%,transparent)] text-[color:var(--sidebar-ring)]',
  handle: '!bg-[color:var(--sidebar-ring)]',
  labelClass: 'text-[color:var(--sidebar-ring)]',
};

export function runNodeAppearance(type: WorkflowNodeType): WorkflowNodeAppearance {
  let appearance: WorkflowNodeAppearance | null = null;
  try {
    appearance = workflowNodeAppearance(type);
  } catch {
    appearance = null;
  }
  if (appearance !== null) {
    return appearance;
  }
  if (type === 'decision') {
    return DECISION_APPEARANCE;
  }
  return { ...DECISION_APPEARANCE, label: type };
}
