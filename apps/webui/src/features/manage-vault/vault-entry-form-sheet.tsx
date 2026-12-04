import type { VaultEntryKind } from '@harnesys/contracts';
import { KeyRoundIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  DetailSheetBody,
  DetailSheetContent,
  DetailSheetFooter,
  DetailSheetHeader,
} from '@/shared/ui/detail-sheet';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Sheet } from '@/shared/ui/sheet';
import { Textarea } from '@/shared/ui/textarea';
import { VAULT_KIND_OPTIONS, type VaultEntryInput, vaultReference } from './vault-entry-model';

interface VaultEntryFormSheetProps {
  open: boolean;
  initialKind: VaultEntryKind;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: VaultEntryInput) => void;
}

export function VaultEntryFormSheet({
  open,
  initialKind,
  pending,
  error,
  onClose,
  onSubmit,
}: VaultEntryFormSheetProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <DetailSheetContent testId="vault-entry-form">
        <VaultEntryForm
          key={`${initialKind}:${open ? 'open' : 'closed'}`}
          initialKind={initialKind}
          pending={pending}
          error={error}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </DetailSheetContent>
    </Sheet>
  );
}

interface VaultEntryFormProps {
  initialKind: VaultEntryKind;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (input: VaultEntryInput) => void;
}

function VaultEntryForm({ initialKind, pending, error, onClose, onSubmit }: VaultEntryFormProps) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState(initialKind);
  const [value, setValue] = useState('');
  const reference = vaultReference(name.trim() || 'NAME', kind);
  const canSave = name.trim().length > 0 && value.length > 0;
  return (
    <>
      <DetailSheetHeader
        icon={
          <EntityIconTile size="lg" tone="accent">
            <KeyRoundIcon />
          </EntityIconTile>
        }
        title="New entry"
        description="Use a stable, descriptive name. References are case-sensitive."
      />
      <DetailSheetBody className="gap-4 px-5 py-4">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="vault-name">Name</FieldLabel>
            <Input
              id="vault-name"
              value={name}
              placeholder="OPENAI_API_KEY"
              autoComplete="off"
              autoFocus
              className="font-mono"
              onChange={(event) => setName(event.target.value)}
            />
            <FieldDescription>
              Referenced as <code className="font-mono">{reference}</code>.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="vault-kind">Kind</FieldLabel>
            <Select
              items={[...VAULT_KIND_OPTIONS]}
              value={kind}
              onValueChange={(next) => {
                if (next === 'secret' || next === 'variable') {
                  setKind(next);
                }
              }}
            >
              <SelectTrigger id="vault-kind" size="sm" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {VAULT_KIND_OPTIONS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <FieldDescription>
              {kind === 'secret'
                ? 'Secrets are write-only and cannot be read back.'
                : 'Variables can be read back by authorized members.'}
            </FieldDescription>
          </Field>
          <Field data-invalid={Boolean(error) || undefined}>
            <FieldLabel htmlFor="vault-value">Value</FieldLabel>
            <Textarea
              id="vault-value"
              value={value}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(error) || undefined}
              className="max-h-48 min-h-24 font-mono"
              placeholder={kind === 'secret' ? 'Paste the secret value' : 'https://example.com'}
              onChange={(event) => setValue(event.target.value)}
            />
            {error ? (
              <FieldError>{error}</FieldError>
            ) : (
              <FieldDescription>{valueHint(kind)}</FieldDescription>
            )}
          </Field>
        </FieldGroup>
      </DetailSheetBody>
      <DetailSheetFooter>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <span className="flex-1" />
        <Button
          type="button"
          size="sm"
          disabled={!canSave || pending}
          onClick={() => onSubmit({ name: name.trim(), kind, value })}
          data-testid="vault-save"
        >
          {pending ? 'Saving...' : 'Save entry'}
        </Button>
      </DetailSheetFooter>
    </>
  );
}

function valueHint(kind: VaultEntryKind): string {
  if (kind === 'secret') {
    return 'The value is encrypted before it is stored and is never rendered again.';
  }
  return 'The value is encrypted at rest and can be read back by authorized members.';
}
