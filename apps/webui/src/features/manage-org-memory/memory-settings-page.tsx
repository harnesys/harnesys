import { MemoryBackgroundPassSection } from './ui/memory-background-pass-section';
import { MemoryModelPinsSection } from './ui/memory-model-pins-section';
import { MemoryTriageRubricSection } from './ui/memory-triage-rubric-section';

export function MemorySettingsPage({ orgId }: { orgId: string }) {
  return (
    <div className="flex flex-col gap-8" data-testid="org-memory-settings-page">
      <MemoryModelPinsSection orgId={orgId} />
      <MemoryTriageRubricSection orgId={orgId} />
      <MemoryBackgroundPassSection orgId={orgId} />
    </div>
  );
}
