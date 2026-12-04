import { SettingsPageHead } from '@/shared/ui/settings-page';
import { MemoryBackgroundPassSection } from './ui/memory-background-pass-section';
import { MemoryModelPinsSection } from './ui/memory-model-pins-section';
import { MemoryTriageRubricSection } from './ui/memory-triage-rubric-section';

export function MemorySettingsPage({ orgId }: { orgId: string }) {
  return (
    <div className="flex w-full flex-col gap-6" data-testid="org-memory-settings-page">
      <SettingsPageHead
        title="Memory"
        description="Model pins, triage rubric, and background passes shared by all agents in this organization."
      />
      <MemoryModelPinsSection orgId={orgId} />
      <MemoryTriageRubricSection orgId={orgId} />
      <MemoryBackgroundPassSection orgId={orgId} />
    </div>
  );
}
