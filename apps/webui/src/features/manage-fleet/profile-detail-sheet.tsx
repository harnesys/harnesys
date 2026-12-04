import type { ExecutionProfileListItem } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { LayersIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { deleteExecutionProfile, executionProfilesQueryKey } from '@/shared/api';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DetailSheetBody,
  DetailSheetContent,
  DetailSheetFooter,
  DetailSheetHeader,
} from '@/shared/ui/detail-sheet';
import { EntityMark } from '@/shared/ui/entity-tile';
import { Sheet } from '@/shared/ui/sheet';
import { toast } from '@/shared/ui/toast';
import { hostCountLabel, profileIsolationLabel, profileKindLabel } from './profile-copy';
import { ProfileDetail } from './profile-detail';

export function ProfileDetailSheet({
  orgId,
  profile,
  onClose,
}: {
  orgId: string;
  profile: ExecutionProfileListItem | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const onDelete = () => {
    if (!profile) {
      return;
    }
    void alert
      .confirm({
        title: `Delete ${profile.name}?`,
        description: 'Runs that target this profile will fall back to the default.',
        confirmText: 'Delete',
        variant: 'destructive',
      })
      .then(async (ok) => {
        if (!ok) {
          return;
        }
        setDeleting(true);
        try {
          await deleteExecutionProfile(orgId, profile.id);
          await queryClient.invalidateQueries({
            queryKey: executionProfilesQueryKey(orgId),
          });
          toast.add({ title: 'Profile deleted', description: profile.name });
          onClose();
        } catch (err) {
          toast.add({ title: err instanceof Error ? err.message : 'Could not delete profile' });
        } finally {
          setDeleting(false);
        }
      });
  };
  return (
    <Sheet
      open={profile !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DetailSheetContent testId="fleet-profile-detail">
        {profile ? (
          <>
            <DetailSheetHeader
              icon={
                <EntityMark
                  size="lg"
                  color="#8B5CF6"
                  className="[&_svg]:size-6"
                  icon={<LayersIcon />}
                />
              }
              title={profile.name}
              badges={
                <>
                  {profile.isDefault ? <RowChip tone="accent">default</RowChip> : null}
                  <RowChip>{profileKindLabel(profile)}</RowChip>
                </>
              }
              description={`${hostCountLabel(profile.nodeIds.length)} · ${profileIsolationLabel(
                profile,
              )} isolation`}
            />
            <DetailSheetBody className="px-5 py-4">
              <ProfileDetail key={profile.id} orgId={orgId} profile={profile} />
            </DetailSheetBody>
            {profile.system ? null : (
              <DetailSheetFooter>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleting}
                  onClick={onDelete}
                  data-testid="fleet-profile-delete"
                >
                  <Trash2Icon />
                  Delete profile
                </Button>
              </DetailSheetFooter>
            )}
          </>
        ) : null}
      </DetailSheetContent>
    </Sheet>
  );
}
