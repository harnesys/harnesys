import type { FeedVisibility } from '@harnesys/contracts';
import { GlobeIcon, LockIcon } from 'lucide-react';
import { useId } from 'react';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';

export function FeedVisibilityField({
  creating,
  value,
  current,
  onChange,
}: {
  creating: boolean;
  value: FeedVisibility;
  current?: FeedVisibility | null;
  onChange: (visibility: FeedVisibility) => void;
}) {
  const visibilityId = useId();
  if (!creating) {
    const isOrg = (current ?? value) === 'org';
    return (
      <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-xs">
        {isOrg ? (
          <>
            <GlobeIcon className="size-3.5 text-muted-foreground" aria-hidden />
            Shared with org
          </>
        ) : (
          <>
            <LockIcon className="size-3.5 text-muted-foreground" aria-hidden />
            Personal
          </>
        )}
      </div>
    );
  }
  return (
    <>
      <RadioGroup
        value={value}
        onValueChange={(next) => onChange(next === 'org' ? 'org' : 'personal')}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
      >
        <div className="flex items-start gap-2 rounded-lg border border-border px-2.5 py-2">
          <RadioGroupItem
            id={`${visibilityId}-personal`}
            value="personal"
            className="mt-0.5"
            data-testid="feed-settings-visibility-personal"
          />
          <label htmlFor={`${visibilityId}-personal`} className="min-w-0 cursor-pointer">
            <span className="flex items-center gap-1.5 font-medium text-xs">
              <LockIcon className="size-3" aria-hidden />
              Personal
            </span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground leading-snug">
              Only you can see this feed. Its read state is always private.
            </span>
          </label>
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-border px-2.5 py-2">
          <RadioGroupItem
            id={`${visibilityId}-org`}
            value="org"
            className="mt-0.5"
            data-testid="feed-settings-visibility-org"
          />
          <label htmlFor={`${visibilityId}-org`} className="min-w-0 cursor-pointer">
            <span className="flex items-center gap-1.5 font-medium text-xs">
              <GlobeIcon className="size-3" aria-hidden />
              Shared with org
            </span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground leading-snug">
              Everyone in the org can see this feed. Creating a shared feed requires owner or admin
              permission.
            </span>
          </label>
        </div>
      </RadioGroup>
      <p className="text-[11px] text-muted-foreground">
        Visibility cannot be changed after creation. Unread counts stay per person.
      </p>
    </>
  );
}
