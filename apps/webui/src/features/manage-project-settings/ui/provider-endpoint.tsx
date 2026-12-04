import type { DriverEndpoint } from '@harnesys/studio-shared';
import { useEffect, useState } from 'react';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';

const CUSTOM_ID = 'custom';
const WORKSPACE_PLACEHOLDER = '{WorkspaceId}';

interface ProviderEndpointFieldsProps {
  apiUrl: string;
  idPrefix: string;
  endpoints: DriverEndpoint[];
  defaultUrl: string;
  onApiUrlChange: (apiUrl: string) => void;
}
export function ProviderEndpointFields({
  apiUrl,
  idPrefix,
  endpoints,
  defaultUrl,
  onApiUrlChange,
}: ProviderEndpointFieldsProps) {
  const presets = endpoints;
  const matched = matchEndpoint(presets, apiUrl);
  const [custom, setCustom] = useState(false);
  const [workspaceId, setWorkspaceId] = useState(() => extractWorkspaceId(matched, apiUrl));
  useEffect(() => {
    setCustom(false);
  }, []);
  const hasPresets = presets.length > 1;
  const selectedId = custom || (apiUrl.trim() && !matched) ? CUSTOM_ID : (matched?.id ?? CUSTOM_ID);
  const selectedPreset = presets.find((item) => item.id === selectedId);
  const needsWorkspace = isWorkspaceTemplate(selectedPreset);
  const items = [
    ...presets.map((item) => ({
      value: item.id,
      label: item.group ? `${item.group} · ${item.label}` : item.label,
    })),
    { value: CUSTOM_ID, label: 'Custom' },
  ];
  const groups = [...new Set(presets.map((item) => item.group).filter((item) => item != null))];
  return (
    <>
      {hasPresets ? (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-endpoint`}>Endpoint</FieldLabel>
          <Select
            items={items}
            value={selectedId}
            onValueChange={(value) => {
              if (value === CUSTOM_ID) {
                setCustom(true);
                return;
              }
              setCustom(false);
              const found = presets.find((item) => item.id === value);
              if (found) {
                onApiUrlChange(resolveEndpointUrl(found, workspaceId));
              }
            }}
          >
            <SelectTrigger id={`${idPrefix}-endpoint`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groups.length > 0
                ? groups.map((group) => (
                    <SelectGroup key={group}>
                      <SelectLabel>{group}</SelectLabel>
                      {presets
                        .filter((item) => item.group === group)
                        .map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.label}
                          </SelectItem>
                        ))}
                    </SelectGroup>
                  ))
                : presets.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
              <SelectGroup>
                <SelectItem value={CUSTOM_ID}>Custom</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          <FieldDescription>
            Plans and keys are not interchangeable. Subscription plans use dedicated keys, and keys
            only work in the region that issued them.
          </FieldDescription>
        </Field>
      ) : null}
      {needsWorkspace ? (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-workspace-id`}>Workspace ID</FieldLabel>
          <Input
            id={`${idPrefix}-workspace-id`}
            value={workspaceId}
            placeholder="llm-…"
            autoComplete="off"
            className="font-mono"
            onChange={(event) => {
              const next = event.target.value.trim();
              setWorkspaceId(next);
              if (matched) {
                onApiUrlChange(resolveEndpointUrl(matched, next));
              }
            }}
          />
          <FieldDescription>
            Model Studio console → Workspace Management → API Host. This region is reached only
            through a workspace-dedicated host.
          </FieldDescription>
        </Field>
      ) : null}
      <Field className={hasPresets ? 'sm:col-span-2' : undefined}>
        <FieldLabel htmlFor={`${idPrefix}-base-url`}>Base URL</FieldLabel>
        <Input
          id={`${idPrefix}-base-url`}
          key={`${idPrefix}-url-${apiUrl}`}
          defaultValue={apiUrl}
          className="font-mono"
          placeholder={defaultUrl}
          onBlur={(event) => {
            const next = event.target.value.trim();
            if (next !== apiUrl) {
              onApiUrlChange(next);
            }
          }}
        />
      </Field>
    </>
  );
}
export function persistedApiUrl(
  endpoints: DriverEndpoint[],
  defaultUrl: string,
  apiUrl: string,
): string | undefined {
  const trimmed = apiUrl.trim();
  if (trimmed) {
    return trimmed;
  }
  if (endpoints.length > 1) {
    return defaultUrl || undefined;
  }
  return undefined;
}
export function hasUnresolvedEndpoint(apiUrl: string | undefined): boolean {
  return (apiUrl ?? '').includes(WORKSPACE_PLACEHOLDER);
}
function isWorkspaceTemplate(endpoint: DriverEndpoint | undefined): boolean {
  return endpoint?.apiUrl.includes(WORKSPACE_PLACEHOLDER) ?? false;
}
function resolveEndpointUrl(endpoint: DriverEndpoint, workspaceId: string): string {
  if (!isWorkspaceTemplate(endpoint)) {
    return endpoint.apiUrl;
  }
  return endpoint.apiUrl.replace(WORKSPACE_PLACEHOLDER, workspaceId || WORKSPACE_PLACEHOLDER);
}
function workspacePattern(endpoint: DriverEndpoint): RegExp | undefined {
  if (!isWorkspaceTemplate(endpoint)) {
    return undefined;
  }
  const parts = stripSlash(endpoint.apiUrl)
    .split(WORKSPACE_PLACEHOLDER)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${parts.join('([^/]+)')}$`);
}
function matchEndpoint(endpoints: DriverEndpoint[], apiUrl: string): DriverEndpoint | undefined {
  const needle = stripSlash(apiUrl.trim());
  if (!needle) {
    return endpoints[0];
  }
  return endpoints.find((item) => {
    const pattern = workspacePattern(item);
    if (pattern) {
      return pattern.test(needle);
    }
    return stripSlash(item.apiUrl) === needle;
  });
}
function extractWorkspaceId(endpoint: DriverEndpoint | undefined, apiUrl: string): string {
  if (!endpoint) {
    return '';
  }
  const pattern = workspacePattern(endpoint);
  if (!pattern) {
    return '';
  }
  const captured = pattern.exec(stripSlash(apiUrl.trim()))?.[1];
  return !captured || captured === WORKSPACE_PLACEHOLDER ? '' : captured;
}
function stripSlash(value: string): string {
  return value.replace(/\/+$/, '');
}
