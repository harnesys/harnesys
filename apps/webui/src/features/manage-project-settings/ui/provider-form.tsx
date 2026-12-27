import type { Driver } from '@harnesys/studio-shared';
import { isDriver } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { catalogQuery } from '@/shared/api';
import { parseOptionalLimit } from '@/shared/lib/limit-input';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { parseProviderHeaders } from '../model/provider-headers';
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
  headers?: Record<string, string>;
  maxConcurrent?: number;
}>) {
  const catalog = useQuery(catalogQuery).data;
  const [name, setName] = useState('');
  const [driver, setDriver] = useState<Driver>('openai');
  const [apiUrl, setApiUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [headersText, setHeadersText] = useState('');
  const [maxConcurrent, setMaxConcurrent] = useState('');
  const selected = catalog?.drivers.find((item) => item.id === driver);
  const endpointUrl = persistedApiUrl(
    selected?.endpoints ?? [],
    selected?.defaultUrl ?? '',
    apiUrl,
  );
  const concurrency = parseOptionalLimit(maxConcurrent);
  const headers = parseProviderHeaders(headersText);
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
          <FieldLabel htmlFor="new-provider-max-concurrent">Concurrent requests</FieldLabel>
          <Input
            id="new-provider-max-concurrent"
            inputMode="numeric"
            value={maxConcurrent}
            placeholder="Unlimited"
            className="max-w-40"
            aria-invalid={concurrency === undefined || undefined}
            onChange={(event) => setMaxConcurrent(event.target.value)}
          />
          <FieldDescription>
            Caps concurrent completion requests to this provider. Embedding and media calls are not
            limited. Blank means unlimited.
          </FieldDescription>
        </Field>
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
        <Field>
          <FieldLabel htmlFor="new-provider-headers">Headers</FieldLabel>
          <Textarea
            id="new-provider-headers"
            value={headersText}
            placeholder={'X-Tenant: acme\nHTTP-Referer: https://example.com'}
            className="min-h-16 resize-y font-mono text-xs leading-relaxed"
            aria-invalid={!headers.ok || undefined}
            onChange={(event) => setHeadersText(event.target.value)}
          />
          <FieldDescription>
            Optional Name: value lines sent with provider requests. An Authorization header
            overrides the key-derived Bearer header for OpenAI-compatible drivers.
          </FieldDescription>
          {!headers.ok ? <p className="text-destructive text-xs">{headers.error}</p> : null}
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" onClick={() => onResolve?.()}>
          Cancel
        </Button>
        <Button
          disabled={
            name.trim().length === 0 ||
            hasUnresolvedEndpoint(endpointUrl) ||
            concurrency === undefined ||
            !headers.ok
          }
          onClick={() => {
            onResolve?.({
              name: name.trim(),
              driver,
              ...(endpointUrl ? { apiUrl: endpointUrl } : {}),
              ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
              ...(headers.ok && Object.keys(headers.headers).length > 0
                ? { headers: headers.headers }
                : {}),
              ...(concurrency !== null && concurrency !== undefined
                ? { maxConcurrent: concurrency }
                : {}),
            });
          }}
        >
          Add provider
        </Button>
      </DialogFooter>
    </>
  );
}
