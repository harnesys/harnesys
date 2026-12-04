import type { Driver } from '@harnesys/studio-shared';
import { isDriver } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { catalogQuery } from '@/shared/api';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger } from '@/shared/ui/select';
import { DRIVER_ITEMS } from './driver-items';
import { DriverLogo, DriverTriggerValue } from './driver-logos';
import {
  hasUnresolvedEndpoint,
  ProviderEndpointFields,
  persistedApiUrl,
} from './provider-endpoint';
export function ProviderForm({
  onResolve,
}: DialogComponentProps<{
  name: string;
  driver: Driver;
  apiUrl?: string;
  apiKey?: string;
}>) {
  const catalog = useQuery(catalogQuery).data;
  const [name, setName] = useState('');
  const [driver, setDriver] = useState<Driver>('openai');
  const [apiUrl, setApiUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const selected = catalog?.drivers.find((item) => item.id === driver);
  const endpointUrl = persistedApiUrl(
    selected?.endpoints ?? [],
    selected?.defaultUrl ?? '',
    apiUrl,
  );
  return (
    <>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="new-provider-name">Name</FieldLabel>
          <Input
            id="new-provider-name"
            value={name}
            placeholder="e.g. OpenAI"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="new-provider-driver">Driver</FieldLabel>
          <Select
            items={DRIVER_ITEMS}
            value={driver}
            onValueChange={(value) => {
              if (value && isDriver(value)) {
                setDriver(value);
                setApiUrl('');
              }
            }}
          >
            <SelectTrigger id="new-provider-driver" className="w-full">
              <DriverTriggerValue driver={driver} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {DRIVER_ITEMS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    <DriverLogo driver={item.value} />
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <ProviderEndpointFields
          apiUrl={apiUrl}
          idPrefix="new-provider"
          endpoints={selected?.endpoints ?? []}
          defaultUrl={selected?.defaultUrl ?? ''}
          onApiUrlChange={setApiUrl}
        />
        <Field>
          <FieldLabel htmlFor="new-provider-key">API key</FieldLabel>
          <Input
            id="new-provider-key"
            type="password"
            value={apiKey}
            placeholder="Optional"
            autoComplete="off"
            className="font-mono"
            onChange={(event) => setApiKey(event.target.value)}
          />
          <FieldDescription>
            Saved to the vault as a secret. You can add or replace it later.
          </FieldDescription>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button
          disabled={name.trim().length === 0 || hasUnresolvedEndpoint(endpointUrl)}
          onClick={() => {
            onResolve?.({
              name: name.trim(),
              driver,
              ...(endpointUrl ? { apiUrl: endpointUrl } : {}),
              ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
            });
          }}
        >
          Add provider
        </Button>
      </DialogFooter>
    </>
  );
}
