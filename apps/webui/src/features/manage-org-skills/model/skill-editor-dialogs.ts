import { dialog } from '@/shared/services/overlay';
import { ImproveSkillDialog } from '../ui/improve-skill-dialog';
import { SkillEditorDialog } from '../ui/skill-editor-dialog';

export function openSkillEditorDialog(orgId: string, name: string) {
  return dialog.open(SkillEditorDialog, {
    title: `Edit skill ${name}`,
    description:
      'Changes are saved as a new version; previous versions stay available for restore.',
    className: 'sm:max-w-3xl',
    testId: 'skill-editor-dialog',
    data: { orgId, name },
  });
}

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
