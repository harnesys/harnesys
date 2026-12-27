import type {
  Driver,
  ModelRateLimits,
  ProviderPublic,
  StudioCatalog,
} from '@harnesys/studio-shared';
import { isDriver } from '@harnesys/studio-shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { limitText, parseOptionalLimit } from '@/shared/lib/limit-input';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import {
  formatProviderHeaders,
  parseProviderHeaders,
  providerHeadersEqual,
} from '../model/provider-headers';
import { DRIVER_ITEMS } from './driver-items';
import { DriverLogo, DriverTriggerValue } from './driver-logos';
import { hasUnresolvedEndpoint, ProviderEndpointFields } from './provider-endpoint';

interface ProviderPatch {
  id: string;
  driver?: Driver;
  apiUrl?: string | null;
  apiKey?: string;
  headers?: Record<string, string>;
  maxConcurrent?: number | null;
  rateLimits?: ModelRateLimits | null;
}

type RateLimitKey = keyof ModelRateLimits;

const RATE_LIMIT_FIELDS: readonly {
  key: RateLimitKey;
  label: string;
  placeholder: string;
}[] = [
  { key: 'rpm', label: 'Requests/min', placeholder: '60' },
  { key: 'rpd', label: 'Requests/day', placeholder: '1000' },
  { key: 'tpm', label: 'Tokens/min', placeholder: '100000' },
  { key: 'tpd', label: 'Tokens/day', placeholder: '1000000' },
];

function ProviderKeyHint({
  orgId,
  apiKeySecretName,
  hasKey,
}: {
  orgId: string;
  apiKeySecretName?: string | null;
  hasKey: boolean;
}) {
  if (apiKeySecretName) {
    return (
      <p className="text-muted-foreground text-xs">
        Linked vault secret: <code className="font-mono">secret:{apiKeySecretName}</code>
        {' · '}
        <Link
          to={studioPath.settings(orgId, 'secrets')}
          className="underline underline-offset-2 hover:text-foreground"
        >
          Manage in Secrets
        </Link>
      </p>
    );
  }
  if (hasKey) {
    return (
      <p className="text-muted-foreground text-xs">
        Key is stored in the org vault. Opening Providers migrates legacy keys automatically.
      </p>
    );
  }
  return null;
}
export function ProviderSettingsFields({
  orgId,
  selected,
  catalog,
  onUpdate,
}: {
  orgId: string;
  selected: ProviderPublic;
  catalog: StudioCatalog | undefined;
  onUpdate: (patch: ProviderPatch) => void;
}) {
  const [keySaved, setKeySaved] = useState(false);
  const [pending, setPending] = useState<{ providerId: string; apiUrl: string } | null>(null);
  const pendingUrl = pending?.providerId === selected.id ? pending.apiUrl : null;
  function saveRateLimit(key: RateLimitKey, raw: string, input: HTMLInputElement) {
    const next = parseOptionalLimit(raw);
    if (next === undefined) {
      input.value = limitText(selected.rateLimits?.[key]);
      toast.add({
        title: 'Invalid rate limit',
        description: 'Enter a whole number of 1 or more, or leave the field blank.',
        type: 'error',
      });
      return;
    }
    const current = selected.rateLimits ?? {};
    if (next === (current[key] ?? null)) {
      return;
    }
    const limits: ModelRateLimits = { ...current };
    if (next === null) {
      delete limits[key];
    } else {
      limits[key] = next;
    }
    onUpdate({
      id: selected.id,
      rateLimits: Object.keys(limits).length > 0 ? limits : null,
    });
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field>
        <FieldLabel htmlFor="provider-driver">Driver</FieldLabel>
        <Select
          items={DRIVER_ITEMS}
          value={selected.driver}
          onValueChange={(value) => {
            if (value && isDriver(value)) {
              const presets = catalog?.drivers.find((item) => item.id === value)?.endpoints ?? [];
              setPending(null);
              onUpdate({
                id: selected.id,
                driver: value,
                apiUrl: presets.length > 1 ? (presets[0]?.apiUrl ?? null) : null,
              });
            }
          }}
        >
          <SelectTrigger id="provider-driver" className="w-full">
            <DriverTriggerValue driver={selected.driver} />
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
        apiUrl={pendingUrl ?? selected.apiUrl ?? ''}
        idPrefix={`provider-${selected.id}`}
        endpoints={catalog?.drivers.find((item) => item.id === selected.driver)?.endpoints ?? []}
        defaultUrl={catalog?.drivers.find((item) => item.id === selected.driver)?.defaultUrl ?? ''}
        onApiUrlChange={(apiUrl) => {
          if (hasUnresolvedEndpoint(apiUrl)) {
            setPending({ providerId: selected.id, apiUrl });
            return;
          }
          setPending(null);
          if (apiUrl === (selected.apiUrl ?? '')) {
            return;
          }
          onUpdate({ id: selected.id, apiUrl: apiUrl || null });
        }}
      />
      <Field className="sm:col-span-2">
        <FieldLabel htmlFor="provider-max-concurrent">Concurrent requests</FieldLabel>
        <Input
          id="provider-max-concurrent"
          key={`${selected.id}-max-concurrent-${selected.maxConcurrent ?? ''}`}
          inputMode="numeric"
          defaultValue={limitText(selected.maxConcurrent)}
          placeholder="Unlimited"
          className="max-w-40"
          onBlur={(event) => {
            const next = parseOptionalLimit(event.target.value);
            if (next === undefined) {
              event.target.value = limitText(selected.maxConcurrent);
              toast.add({
                title: 'Invalid concurrent requests',
                description: 'Enter a whole number of 1 or more, or leave the field blank.',
                type: 'error',
              });
              return;
            }
            if (next === (selected.maxConcurrent ?? null)) {
              return;
            }
            onUpdate({ id: selected.id, maxConcurrent: next });
          }}
        />
        <p className="text-muted-foreground text-xs">
          Caps concurrent completion requests to this provider. Embedding and media calls are not
          limited. Blank means unlimited.
        </p>
      </Field>
      <Field className="sm:col-span-2">
        <FieldLabel>Provider rate limits</FieldLabel>
        <p className="text-muted-foreground text-xs">
          Defaults for every model on this provider. A model's own rate limits override these field
          by field. Blank fields inherit the provider limit.
        </p>
        <div className="grid grid-cols-2 gap-4">
          {RATE_LIMIT_FIELDS.map((field) => (
            <div key={field.key} className="grid gap-2">
              <FieldLabel htmlFor={`provider-rate-${field.key}`}>{field.label}</FieldLabel>
              <Input
                id={`provider-rate-${field.key}`}
                key={`${selected.id}-rate-${field.key}-${selected.rateLimits?.[field.key] ?? ''}`}
                inputMode="numeric"
                className="font-mono"
                defaultValue={limitText(selected.rateLimits?.[field.key])}
                placeholder={field.placeholder}
                onBlur={(event) => saveRateLimit(field.key, event.target.value, event.target)}
              />
            </div>
          ))}
        </div>
      </Field>
      <Field className="sm:col-span-2">
        <div className="flex items-center justify-between">
          <FieldLabel htmlFor="provider-key">API key</FieldLabel>
          {keySaved ? (
            <span className="font-mono text-[10px] text-live uppercase tracking-wide">Saved</span>
          ) : null}
        </div>
        <Input
          id="provider-key"
          key={`${selected.id}-key-${selected.hasKey}-${selected.apiKeySecretName ?? ''}`}
          type="password"
          defaultValue=""
          placeholder={selected.hasKey ? 'Replace stored key' : 'Paste API key'}
          autoComplete="off"
          className="font-mono"
          onFocus={() => setKeySaved(false)}
          onBlur={(event) => {
            const apiKey = event.target.value.trim();
            if (!apiKey) {
              return;
            }
            onUpdate({ id: selected.id, apiKey });
            event.target.value = '';
            setKeySaved(true);
          }}
        />
        {selected.hasKey ? null : (
          <p className="text-muted-foreground text-xs">
            No key yet. The key is stored in the vault as a secret and never shown again.
          </p>
        )}
        <ProviderKeyHint
          orgId={orgId}
          apiKeySecretName={selected.apiKeySecretName}
          hasKey={selected.hasKey}
        />
      </Field>
      <Field className="sm:col-span-2">
        <FieldLabel htmlFor="provider-headers">Headers</FieldLabel>
        <Textarea
          id="provider-headers"
          key={`${selected.id}-headers-${formatProviderHeaders(selected.headers)}`}
          defaultValue={formatProviderHeaders(selected.headers)}
          placeholder={'X-Tenant: acme\nHTTP-Referer: https://example.com'}
          className="min-h-16 resize-y font-mono text-xs leading-relaxed"
          onBlur={(event) => {
            const parsed = parseProviderHeaders(event.target.value);
            if (!parsed.ok) {
              event.target.value = formatProviderHeaders(selected.headers);
              toast.add({
                title: 'Invalid headers',
                description: parsed.error,
                type: 'error',
              });
              return;
            }
            if (providerHeadersEqual(parsed.headers, selected.headers)) {
              return;
            }
            onUpdate({ id: selected.id, headers: parsed.headers });
          }}
        />
        <p className="text-muted-foreground text-xs">
          Optional Name: value lines sent with provider requests. An Authorization header overrides
          the key-derived Bearer header for OpenAI-compatible drivers.
        </p>
      </Field>
    </div>
  );
}
