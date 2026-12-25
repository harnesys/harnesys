import { Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { Project } from '@/entities/project';
import { openDetachSourceDialog } from '@/features/detach-source';
import { afterProjectRemoved } from '@/features/ide';
import { Button } from '@/shared/ui/button';
import { DangerZone, SettingsSection } from '@/shared/ui/settings-kit';
import { detachTargetFor } from '../model/project-targets';

export function LifecycleSection({
  project,
  orgId,
  onClose,
}: {
  project: Project;
  orgId: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const detachTarget = detachTargetFor(project);
  if (project.isDefault) {
    return (
      <SettingsSection label="Danger" testId="source-lifecycle">
        <p className="px-1 text-muted-foreground text-sm">
          The default source cannot be detached. Choose another default source first.
        </p>
      </SettingsSection>
    );
  }
  return (
    <SettingsSection label="Danger" testId="source-lifecycle">
      <DangerZone
        title="Detach source"
        description="Removes registry rows, index entries, and terminals. Files stay unless you opt in."
      >
        <Button
          variant="destructive"
          size="sm"
          onClick={() => {
            void openDetachSourceDialog(detachTarget, orgId).then((detached) => {
              if (!detached) {
                return;
              }
              afterProjectRemoved(
                (to) => {
                  void navigate(to);
                },
                orgId,
                project.id,
              );
              onClose();
            });
          }}
          data-testid="source-detach"
        >
          <Trash2Icon />
          Detach
        </Button>
      </DangerZone>
    </SettingsSection>
  );
}
