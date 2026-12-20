import type { WorkflowNodeType } from '@harnesys/contracts';
import { workflowNodeAppearance } from '@/features/workflows/common';

export function WorkflowNodeAppearanceLabel({ type }: { type: WorkflowNodeType }) {
  return <>{workflowNodeAppearance(type).label}</>;
}
