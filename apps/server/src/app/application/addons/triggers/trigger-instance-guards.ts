import { AddonException } from '../../../domain/addons/errors.ts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';

export function assertLiveTriggerInstance(instance: TriggerInstanceRow): void {
  if (instance.archivedAt !== null) {
    throw new AddonException(
      'invalid_params',
      409,
      `trigger instance is archived: ${instance.id}; restore it first (automation_lifecycle action "unarchive")`,
    );
  }
}
