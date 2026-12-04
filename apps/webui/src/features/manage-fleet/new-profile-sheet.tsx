import { LayersIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  DetailSheetBody,
  DetailSheetContent,
  DetailSheetFooter,
  DetailSheetHeader,
} from '@/shared/ui/detail-sheet';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Sheet } from '@/shared/ui/sheet';

export function NewProfileSheet({
  open,
  onOpenChange,
  name,
  onNameChange,
  busy,
  error,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onNameChange: (name: string) => void;
  busy: boolean;
  error: string | null;
  onCreate: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <DetailSheetContent testId="fleet-profile-create-sheet">
        <DetailSheetHeader
          icon={
            <EntityIconTile size="lg" tone="accent">
              <LayersIcon />
            </EntityIconTile>
          }
          title="New profile"
          description="Name the pool after the machines it points at. Assign hosts after creating it."
        />
        <DetailSheetBody className="gap-4 px-5 py-4">
          {error ? <SettingsErrorBanner message={error} testId="fleet-profiles-error" /> : null}
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="new-profile-name">Name</FieldLabel>
              <Input
                id="new-profile-name"
                value={name}
                onChange={(event) => onNameChange(event.target.value)}
                placeholder="Laptop workers"
                autoFocus
                data-testid="fleet-profile-name"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    onCreate();
                  }
                }}
              />
            </Field>
          </FieldGroup>
        </DetailSheetBody>
        <DetailSheetFooter>
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <span className="flex-1" />
          <Button
            type="button"
            size="sm"
            disabled={busy || !name.trim()}
            onClick={onCreate}
            data-testid="fleet-profile-create"
          >
            {busy ? 'Creating...' : 'Create profile'}
          </Button>
        </DetailSheetFooter>
      </DetailSheetContent>
    </Sheet>
  );
}
