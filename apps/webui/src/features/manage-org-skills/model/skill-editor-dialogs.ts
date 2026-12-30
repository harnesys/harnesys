import { dialog } from '@/shared/services/overlay';
import { ImproveSkillDialog } from '../ui/improve-skill-dialog';

export { openCreateSkillDialog, openSkillEditorDialog } from './open-skill-editor';

export function openImproveSkillDialog(orgId: string) {
  return dialog.open(ImproveSkillDialog, {
    title: 'Improve skill from this conversation',
    description:
      'Pick the skill to refine. The agent reads this thread, then proposes a diff for your approval in Inbox.',
    className: 'sm:max-w-md',
    testId: 'improve-skill-dialog',
    data: { orgId },
  });
}
