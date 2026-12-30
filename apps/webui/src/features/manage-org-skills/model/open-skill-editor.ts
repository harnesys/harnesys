import { dialog } from '@/shared/services/overlay';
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
