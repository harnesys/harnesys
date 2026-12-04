import type { DiscoveredModelView, ProviderPublic, StudioCatalog } from '@harnesys/studio-shared';
import { Trash2Icon } from 'lucide-react';
import { initialsFromLabel } from '@/features/manage-agent';
import type { UpdateProviderInput } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import {
  DetailSection,
  DetailSheetBody,
  DetailSheetContent,
  DetailSheetFooter,
  DetailSheetHeader,
} from '@/shared/ui/detail-sheet';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { SettingsToggle } from '@/shared/ui/settings-kit';
import { Sheet } from '@/shared/ui/sheet';
import { StatusDot } from '@/shared/ui/status-dot';
import { DriverLogo, hasDriverLogo } from './driver-logos';
import { providerDriverLabel, providerModelsAttached } from './provider-display';
import type { ModelAttachInput, ModelDetachInput, ModelPatchInput } from './provider-model-row';
import { ProviderModelsSection } from './provider-models-section';
import { ProviderSettingsFields } from './provider-settings-fields';

interface ProviderDetailSheetProps {
  provider: ProviderPublic | null;
  orgId: string;
  catalog: StudioCatalog | undefined;
  found: DiscoveredModelView[] | null;
  discovering: boolean;
  deleting: boolean;
  onClose: () => void;
  onUpdate: (input: UpdateProviderInput & { id: string }) => void;
  onDiscover: () => void;
  onAttach: (input: ModelAttachInput) => void;
  onPatchModel: (input: ModelPatchInput) => void;
  onDetach: (input: ModelDetachInput) => void;
  onDelete: () => void;
}

export function ProviderDetailSheet({
  provider,
  orgId,
  catalog,
  found,
  discovering,
  deleting,
  onClose,
  onUpdate,
  onDiscover,
  onAttach,
  onPatchModel,
  onDetach,
  onDelete,
}: ProviderDetailSheetProps) {
  return (
    <Sheet
      open={provider !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      {provider ? (
        <DetailSheetContent testId="provider-detail">
          <DetailSheetHeader
            icon={
              <EntityIconTile
                size="lg"
                tone={provider.enabled ? 'accent' : 'neutral'}
                className="font-medium font-mono text-[10px]"
              >
                {hasDriverLogo(provider.driver) ? (
                  <DriverLogo driver={provider.driver} />
                ) : (
                  initialsFromLabel(provider.name)
                )}
              </EntityIconTile>
            }
            title={provider.name}
            description={
              <>
                <span>{providerDriverLabel(provider.driver)}</span>
                <span>·</span>
                <span>{providerModelsAttached(provider.models.length)}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1.5">
                  <StatusDot tone={provider.enabled ? 'ok' : 'off'} />
                  {provider.enabled ? 'Enabled' : 'Disabled'}
                </span>
              </>
            }
          />
          <DetailSheetBody>
            <div className="border-border/40 border-b px-5 py-1">
              <SettingsToggle
                id="provider-enabled"
                label="Enabled"
                description="Turn off to stop agents from using this provider's models. Nothing is deleted."
                checked={provider.enabled}
                onCheckedChange={(enabled) => onUpdate({ id: provider.id, enabled })}
              />
            </div>
            <DetailSection title="Connection">
              <ProviderSettingsFields
                orgId={orgId}
                selected={provider}
                catalog={catalog}
                onUpdate={onUpdate}
              />
            </DetailSection>
            <div className="border-border/40 border-b px-5 pb-5">
              <ProviderModelsSection
                orgId={orgId}
                selected={provider}
                found={found}
                discovering={discovering}
                onDiscover={onDiscover}
                onAttach={onAttach}
                onPatchModel={onPatchModel}
                onDetach={onDetach}
              />
            </div>
          </DetailSheetBody>
          <DetailSheetFooter>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleting}
              data-testid="provider-delete"
              onClick={onDelete}
            >
              <Trash2Icon />
              Delete provider
            </Button>
            <p className="ml-auto text-muted-foreground text-xs">Changes save automatically.</p>
          </DetailSheetFooter>
        </DetailSheetContent>
      ) : null}
    </Sheet>
  );
}
