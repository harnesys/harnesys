import type { VaultEntry } from '@harnesys/contracts';
import { BracesIcon, KeyRoundIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DetailSection,
  DetailSheetBody,
  DetailSheetContent,
  DetailSheetFooter,
  DetailSheetHeader,
} from '@/shared/ui/detail-sheet';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { Sheet } from '@/shared/ui/sheet';
import { Textarea } from '@/shared/ui/textarea';
import { vaultEntryKey, vaultKindLabel, vaultReference } from './vault-entry-model';

interface VaultEntrySheetProps {
  entry: VaultEntry | null;
  busy: boolean;
  deleting: boolean;
  onClose: () => void;
  onSave: (entry: VaultEntry, value: string) => void;
  onDelete: (entry: VaultEntry) => void;
}

export function VaultEntrySheet({
  entry,
  busy,
  deleting,
  onClose,
  onSave,
  onDelete,
}: VaultEntrySheetProps) {
  return (
    <Sheet
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DetailSheetContent testId="vault-entry-sheet">
        {entry ? (
          <VaultEntryDetail
            key={vaultEntryKey(entry)}
            entry={entry}
            busy={busy}
            deleting={deleting}
            onSave={onSave}
            onDelete={onDelete}
          />
        ) : null}
      </DetailSheetContent>
    </Sheet>
  );
}

interface VaultEntryDetailProps {
  entry: VaultEntry;
  busy: boolean;
  deleting: boolean;
  onSave: (entry: VaultEntry, value: string) => void;
  onDelete: (entry: VaultEntry) => void;
}

function VaultEntryDetail({ entry, busy, deleting, onSave, onDelete }: VaultEntryDetailProps) {
  const secret = entry.kind === 'secret';
  const timeZone = useOrgTimeZone();
  const [draft, setDraft] = useState(secret ? '' : (entry.value ?? ''));
  const updated = entry.updatedAt ? formatDateTime(entry.updatedAt, timeZone) : null;
  return (
    <>
      <DetailSheetHeader
        icon={
          <EntityIconTile size="lg" tone={secret ? 'accent' : 'neutral'}>
            {secret ? <KeyRoundIcon /> : <BracesIcon />}
          </EntityIconTile>
        }
        title={entry.name}
        badges={<RowChip>{vaultKindLabel(entry.kind)}</RowChip>}
        description={
          <>
            <span className="font-mono">{vaultReference(entry.name, entry.kind)}</span>
            {updated ? (
              <>
                <span aria-hidden="true">·</span>
                <span>Updated {updated}</span>
              </>
            ) : null}
          </>
        }
      />
      <DetailSheetBody>
        <DetailSection
          title="Value"
          actions={<RowChip>{secret ? 'Write-only' : 'Readable'}</RowChip>}
        >
          <Textarea
            value={draft}
            placeholder={secret ? 'New secret value' : 'New value'}
            autoComplete="off"
            spellCheck={false}
            className="max-h-40 min-h-20 font-mono"
            data-testid={`vault-value-${entry.name}`}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-[11px] text-muted-foreground leading-4">
              {secret
                ? 'Consumers resolve the new value on their next request.'
                : 'The stored value is replaced immediately.'}
            </p>
            <Button
              type="button"
              size="sm"
              disabled={draft.length === 0 || busy}
              onClick={() => onSave(entry, draft)}
              data-testid={`vault-save-${entry.name}`}
            >
              {valueActionLabel(secret, busy)}
            </Button>
          </div>
        </DetailSection>
      </DetailSheetBody>
      <DetailSheetFooter>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={deleting}
          onClick={() => onDelete(entry)}
          data-testid={`vault-delete-${entry.name}`}
        >
          <Trash2Icon />
          Delete {entry.kind}
        </Button>
      </DetailSheetFooter>
    </>
  );
}

function valueActionLabel(secret: boolean, busy: boolean): string {
  if (busy) {
    return 'Saving...';
  }
  return secret ? 'Replace value' : 'Save value';
}
