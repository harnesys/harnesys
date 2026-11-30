import type { GenerateHostKeyResult } from '@harnesys/contracts';
import { FolderSearchIcon } from 'lucide-react';
import { useState } from 'react';
import { Controller, type UseFormReturn, useWatch } from 'react-hook-form';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { SecretRefField } from '@/shared/ui/secret-ref-field';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { FolderBrowserDialog } from '@/widgets/folder-browser';
import type { HostFormInput, HostFormOutput } from './host-form-fields';
import { HostGenerateKey } from './host-generate-key';

interface HostAuthFieldsProps {
  orgId: string;
  form: UseFormReturn<HostFormInput, unknown, HostFormOutput>;
  generated: GenerateHostKeyResult | null;
  onGenerated: (result: GenerateHostKeyResult) => void;
}

export function HostAuthFields({ orgId, form, generated, onGenerated }: HostAuthFieldsProps) {
  const authMethod = useWatch({ control: form.control, name: 'authMethod' });
  const keySource = useWatch({ control: form.control, name: 'keySource' });
  const [browsingKey, setBrowsingKey] = useState<{ dir?: string } | null>(null);

  return (
    <Tabs
      value={authMethod}
      onValueChange={(value) => {
        if (value === 'agent' || value === 'password' || value === 'key') {
          form.setValue('authMethod', value);
        }
      }}
      data-testid="host-auth-tabs"
    >
      <TabsList className="w-full">
        <TabsTrigger value="agent" className="flex-1" data-testid="host-auth-agent">
          Agent / default
        </TabsTrigger>
        <TabsTrigger value="password" className="flex-1" data-testid="host-auth-password">
          Password
        </TabsTrigger>
        <TabsTrigger value="key" className="flex-1" data-testid="host-auth-key">
          Private key
        </TabsTrigger>
      </TabsList>

      <TabsContent value="agent">
        <p className="text-muted-foreground text-xs leading-relaxed">
          Use the ssh-agent and ~/.ssh/config of this machine. No secret is stored in the
          organization.
        </p>
      </TabsContent>

      <TabsContent value="password">
        <Controller
          control={form.control}
          name="passwordRef"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid || undefined}>
              <FieldLabel htmlFor="host-password-secret">Password secret</FieldLabel>
              <SecretRefField
                orgId={orgId}
                id="host-password-secret"
                value={field.value}
                onChange={field.onChange}
                invalid={fieldState.invalid}
                testId="host-secret-password"
              />
              <FieldDescription>
                The password is read from the Vault when the relay opens a connection.
              </FieldDescription>
              {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
            </Field>
          )}
        />
      </TabsContent>

      <TabsContent value="key">
        <Tabs
          value={keySource}
          onValueChange={(value) => {
            if (value === 'vault' || value === 'file' || value === 'generate') {
              form.setValue('keySource', value);
            }
          }}
          data-testid="host-key-source-tabs"
        >
          <TabsList variant="line" className="w-full">
            <TabsTrigger value="vault" data-testid="host-key-vault">
              Vault
            </TabsTrigger>
            <TabsTrigger value="file" data-testid="host-key-file">
              File on this machine
            </TabsTrigger>
            <TabsTrigger value="generate" data-testid="host-key-generate">
              Generate
            </TabsTrigger>
          </TabsList>

          <TabsContent value="vault">
            <div className="flex flex-col gap-3">
              <Controller
                control={form.control}
                name="keyRef"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="host-key-secret">Private key secret</FieldLabel>
                    <SecretRefField
                      orgId={orgId}
                      id="host-key-secret"
                      value={field.value}
                      onChange={field.onChange}
                      invalid={fieldState.invalid}
                      testId="host-secret-key"
                    />
                    {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="passphraseRef"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="host-key-passphrase">Passphrase secret</FieldLabel>
                    <SecretRefField
                      orgId={orgId}
                      id="host-key-passphrase"
                      value={field.value}
                      onChange={field.onChange}
                      placeholder="Optional"
                      testId="host-secret-passphrase"
                    />
                  </Field>
                )}
              />
            </div>
          </TabsContent>

          <TabsContent value="file">
            <div className="flex flex-col gap-3">
              <Controller
                control={form.control}
                name="keyFile"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid || undefined}>
                    <FieldLabel htmlFor="host-key-path">Private key path</FieldLabel>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Input
                        id="host-key-path"
                        className="min-w-0 flex-1"
                        value={field.value}
                        placeholder="~/.ssh/id_ed25519"
                        data-testid="host-field-key-file"
                        onChange={(event) => field.onChange(event.target.value)}
                      />
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        title="Browse key files"
                        aria-label="Browse key files"
                        data-testid="host-key-file-browse"
                        onClick={() =>
                          setBrowsingKey({ dir: keyDirectory(form.getValues('keyFile')) })
                        }
                      >
                        <FolderSearchIcon className="size-3.5" />
                      </Button>
                    </div>
                    <FieldDescription>
                      The relay reads this file from its own filesystem. The path is stored, the
                      file content is not.
                    </FieldDescription>
                    {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="passphraseRef"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="host-key-file-passphrase">Passphrase secret</FieldLabel>
                    <SecretRefField
                      orgId={orgId}
                      id="host-key-file-passphrase"
                      value={field.value}
                      onChange={field.onChange}
                      placeholder="Optional"
                      testId="host-secret-file-passphrase"
                    />
                  </Field>
                )}
              />
            </div>
            {browsingKey ? (
              <FolderBrowserDialog
                orgId={orgId}
                nodeLabel="this machine"
                files
                {...(browsingKey.dir ? { initialPath: browsingKey.dir } : {})}
                onResolve={(path) => {
                  setBrowsingKey(null);
                  if (path) {
                    form.setValue('keyFile', path, { shouldDirty: true });
                    form.clearErrors('keyFile');
                  }
                }}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="generate">
            <HostGenerateKey
              orgId={orgId}
              form={form}
              generated={generated}
              onGenerated={onGenerated}
            />
          </TabsContent>
        </Tabs>
      </TabsContent>
    </Tabs>
  );
}

function keyDirectory(path: string): string | undefined {
  const trimmed = path.trim();
  const slash = trimmed.lastIndexOf('/');
  if (slash > 0) {
    return trimmed.slice(0, slash);
  }
  return slash === 0 ? '/' : undefined;
}
