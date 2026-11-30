import type { GenerateHostKeyResult } from '@harnesys/contracts';
import { CheckIcon, CopyIcon, Loader2Icon } from 'lucide-react';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { generateHostKey } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import type { HostFormInput, HostFormOutput } from './host-form-fields';

interface HostGenerateKeyProps {
  orgId: string;
  form: UseFormReturn<HostFormInput, unknown, HostFormOutput>;
  generated: GenerateHostKeyResult | null;
  onGenerated: (result: GenerateHostKeyResult) => void;
}

export function HostGenerateKey({ orgId, form, generated, onGenerated }: HostGenerateKeyProps) {
  const [keyName, setKeyName] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'public' | 'command' | null>(null);
  const oneLiner = generated ? `echo "${generated.publicKey}" >> ~/.ssh/authorized_keys` : '';

  const generate = async () => {
    const name = keyName.trim();
    if (!name) {
      setError('Give the key a name, for example prod-vps-key');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await generateHostKey(orgId, {
        name,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
      form.setValue('keyRef', result.secretRef, { shouldValidate: true });
      onGenerated(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate a key');
    } finally {
      setBusy(false);
    }
  };

  const copy = (kind: 'public' | 'command', value: string) => {
    void navigator.clipboard.writeText(value);
    setCopied(kind);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="host-generate-name">Key name</FieldLabel>
          <Input
            id="host-generate-name"
            value={keyName}
            placeholder="prod-vps-key"
            data-testid="host-generate-name"
            onChange={(event) => setKeyName(event.target.value)}
          />
          <FieldDescription>Stored in the Vault as secret:NAME.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="host-generate-comment">Comment</FieldLabel>
          <Input
            id="host-generate-comment"
            value={comment}
            placeholder="harnesys relay"
            data-testid="host-generate-comment"
            onChange={(event) => setComment(event.target.value)}
          />
          <FieldDescription>Optional, written into the public key.</FieldDescription>
        </Field>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={busy}
        onClick={() => void generate()}
        data-testid="host-generate"
      >
        {busy ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
        {generated ? 'Generate another key' : 'Generate key'}
      </Button>
      {error ? <FieldError>{error}</FieldError> : null}
      {generated ? (
        <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
          <p className="text-muted-foreground text-xs">
            Key stored as <span className="font-mono">{generated.secretRef}</span>. Add the public
            key to the target machine, then save this connection.
          </p>
          <pre
            className="max-h-28 overflow-y-auto whitespace-pre-wrap break-all rounded-md border bg-background p-2 font-mono text-xs"
            data-testid="host-generated-public-key"
          >
            {generated.publicKey}
          </pre>
          <div className="flex flex-wrap gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => copy('public', generated.publicKey)}
            >
              {copied === 'public' ? (
                <CheckIcon className="size-3.5" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
              Copy public key
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => copy('command', oneLiner)}
              data-testid="host-generated-copy-command"
            >
              {copied === 'command' ? (
                <CheckIcon className="size-3.5" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
              Copy authorized_keys command
            </Button>
          </div>
          <code className="break-all rounded-md border bg-background p-2 font-mono text-xs">
            {oneLiner}
          </code>
        </div>
      ) : null}
    </div>
  );
}
