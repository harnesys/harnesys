import type { VaultEntry } from '@harnesys/contracts';
import type { ProviderPublic } from '@harnesys/studio-shared';
import { BracesIcon, KeyRoundIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { studioPath } from '@/shared/config/routes';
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
import {
  providersUsingSecret,
  vaultEntryKey,
  vaultKindLabel,
  vaultReference,
} from './vault-entry-model';

interface VaultEntrySheetProps {
  orgId: string;
  entry: VaultEntry | null;
  providers: ProviderPublic[];
  busy: boolean;
  deleting: boolean;
  onClose: () => void;
  onSave: (entry: VaultEntry, value: string) => void;
  onDelete: (entry: VaultEntry) => void;
}

export function VaultEntrySheet({
  orgId,
  entry,
  providers,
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
            orgId={orgId}
            entry={entry}
            providers={providers}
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
  orgId: string;
  entry: VaultEntry;
  providers: ProviderPublic[];
  busy: boolean;
  deleting: boolean;
  onSave: (entry: VaultEntry, value: string) => void;
  onDelete: (entry: VaultEntry) => void;
}

function VaultEntryDetail({
  orgId,
  entry,
  providers,
  busy,
  deleting,
  onSave,
  onDelete,
}: VaultEntryDetailProps) {
  const secret = entry.kind === 'secret';
  const timeZone = useOrgTimeZone();
  const [draft, setDraft] = useState(secret ? '' : (entry.value ?? ''));
  const users = providersUsingSecret(entry, providers);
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
        {secret ? (
          <DetailSection title="Used by" count={users.length}>
            {users.length > 0 ? (
              <ul className="flex flex-col gap-1 text-sm">
                {users.map((provider) => (
                  <li key={provider.id}>
                    <Link
                      to={studioPath.settings(orgId, 'providers')}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      {provider.name}
                    </Link>
                    <span className="text-muted-foreground"> · provider</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-xs leading-4">
                No provider uses this secret. MCP servers, hosts, and add-ons may still reference it
                by name.
              </p>
            )}
          </DetailSection>
        ) : null}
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
          <p className="text-muted-foreground text-xs leading-4">
            {secret
              ? 'Consumers resolve the new value on their next request.'
              : 'The stored value is replaced immediately.'}
          </p>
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
        <Button
          type="button"
          size="sm"
          className="ml-auto"
          disabled={draft.length === 0 || busy}
          onClick={() => onSave(entry, draft)}
          data-testid={`vault-save-${entry.name}`}
        >
          {valueActionLabel(secret, busy)}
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
