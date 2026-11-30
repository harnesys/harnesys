import { DEFAULT_WEB_SEARCH_SETTINGS } from '@harnesys/contracts';
import type { PackConfig } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import type { PermissionGate } from 'harnesys';
import { WebsiteLoginAllowlist } from '@/features/manage-agent/ui/web-pack-browser-logins';
import {
  type EngineSpec,
  type OrgBrowserView,
  orgBrowserQuery,
} from '@/features/manage-org-browser/org-browser-api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgSettingsQuery } from '@/shared/api/org-skills';
import { Badge } from '@/shared/ui/badge';
import { Checkbox } from '@/shared/ui/checkbox';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { WebPackSearchOverrides } from './web-pack-search-overrides';

const WEB_ENGINE_ORG_DEFAULT = 'org-default';

interface WebEngineOption {
  value: string;
  engineId: string;
  label: string;
}

function engineLabel(engines: readonly EngineSpec[], engineId: string): string {
  return engines.find((engine) => engine.id === engineId)?.label ?? engineId;
}

function engineIdOf(value: string): string {
  const at = value.indexOf('@');
  return at <= 0 ? value : value.slice(0, at);
}

function versionOf(value: string, engineId: string): string | undefined {
  if (value === engineId || !value.startsWith(`${engineId}@`)) {
    return undefined;
  }
  return value.slice(engineId.length + 1);
}

function isUsableEntry(entry: { installed: boolean; enabled: boolean; broken?: boolean }): boolean {
  return entry.installed && entry.enabled && entry.broken !== true;
}

function installedEngineOptions(view: OrgBrowserView | undefined): WebEngineOption[] {
  if (!view) {
    return [];
  }
  const options: WebEngineOption[] = [];
  const seen = new Set<string>();
  for (const host of view.hosts) {
    for (const entry of host.entries) {
      if (!isUsableEntry(entry)) {
        continue;
      }
      const label = engineLabel(view.engines, entry.engineId);
      const versions = entry.versions ?? (entry.version !== undefined ? [entry.version] : []);
      const values =
        versions.length > 0
          ? versions.map((version) => `${entry.engineId}@${version}`)
          : [entry.engineId];
      for (const value of values) {
        if (seen.has(value)) {
          continue;
        }
        seen.add(value);
        const version = versionOf(value, entry.engineId);
        options.push({
          value,
          engineId: entry.engineId,
          label: version === undefined ? label : `${label} ${version}`,
        });
      }
    }
  }
  return options;
}

function primaryOptionValue(view: OrgBrowserView | undefined, engineId: string): string | null {
  if (!view) {
    return null;
  }
  for (const host of view.hosts) {
    const entry = host.entries.find(
      (candidate) => candidate.engineId === engineId && isUsableEntry(candidate),
    );
    if (entry === undefined) {
      continue;
    }
    return entry.version !== undefined ? `${engineId}@${entry.version}` : engineId;
  }
  return null;
}

export function WebPackSettings({
  config,
  processGate,
  onChange,
}: {
  config: PackConfig;
  processGate: PermissionGate;
  onChange: (next: PackConfig) => void;
}) {
  const orgId = getActiveOrgId() ?? '';
  const browserQuery = useQuery(orgBrowserQuery(orgId));
  const orgSearchQuery = useQuery(orgSettingsQuery(orgId));
  const orgSearch = orgSearchQuery.data?.webSearch ?? DEFAULT_WEB_SEARCH_SETTINGS;
  const engineCatalog = browserQuery.data?.engines ?? [];
  const orgDefaultEngineId =
    browserQuery.data !== undefined && browserQuery.data.defaultEngine !== 'auto'
      ? browserQuery.data.defaultEngine
      : null;
  const spec = config.spec ?? {};
  const pinnedRaw =
    typeof spec.engine === 'string' &&
    spec.engine !== '' &&
    spec.engine !== 'auto' &&
    spec.engine !== WEB_ENGINE_ORG_DEFAULT
      ? spec.engine
      : null;
  const installedOptions = installedEngineOptions(browserQuery.data);
  const orgDefaultPrimary =
    orgDefaultEngineId === null ? null : primaryOptionValue(browserQuery.data, orgDefaultEngineId);
  const pinnedPrimary =
    pinnedRaw === null
      ? null
      : (primaryOptionValue(browserQuery.data, engineIdOf(pinnedRaw)) ?? pinnedRaw);
  const selectedValue = pinnedPrimary ?? orgDefaultPrimary ?? '';
  const selectedId = engineIdOf(selectedValue);
  const fallbackLabel = `${engineLabel(engineCatalog, selectedId)}${
    versionOf(selectedValue, selectedId) === undefined
      ? ''
      : ` ${versionOf(selectedValue, selectedId)}`
  }`;
  const engineOptions: WebEngineOption[] =
    selectedValue !== '' && !installedOptions.some((option) => option.value === selectedValue)
      ? [...installedOptions, { value: selectedValue, engineId: selectedId, label: fallbackLabel }]
      : installedOptions;
  const selectedEngineSpec = engineCatalog.find((candidate) => candidate.id === selectedId);
  const allowPrivateNetwork = spec.allowPrivateNetwork === true;
  const stealth = spec.stealth === true;
  const headed = spec.headed === true;
  const browserLoginRefs = Array.isArray(spec.browserLoginRefs)
    ? spec.browserLoginRefs.filter((id): id is string => typeof id === 'string')
    : [];
  function patchSpec(partial: Record<string, unknown>) {
    const nextSpec = { ...spec, ...partial };
    if (typeof nextSpec.searxngUrl === 'string' && nextSpec.searxngUrl.trim() === '') {
      delete nextSpec.searxngUrl;
    }
    if (nextSpec.engine === WEB_ENGINE_ORG_DEFAULT) {
      delete nextSpec.engine;
    }
    if (nextSpec.provider === undefined) {
      delete nextSpec.provider;
    }
    if (nextSpec.maxResults === undefined) {
      delete nextSpec.maxResults;
    }
    if (Array.isArray(nextSpec.browserLoginRefs) && nextSpec.browserLoginRefs.length === 0) {
      delete nextSpec.browserLoginRefs;
    }
    onChange({ spec: nextSpec });
  }
  return (
    <FieldGroup className="gap-2">
      <WebPackSearchOverrides
        spec={spec}
        orgSearch={orgSearch}
        orgSearchUnavailable={orgSearchQuery.isError}
        onChange={patchSpec}
      />
      <p className="font-medium text-muted-foreground text-xs">Browser</p>
      <Field>
        <FieldLabel htmlFor="pack-web-engine">Engine</FieldLabel>
        <Select
          value={selectedValue}
          onValueChange={(value) => {
            if (typeof value !== 'string') {
              return;
            }
            if (orgDefaultPrimary !== null && value === orgDefaultPrimary) {
              patchSpec({ engine: WEB_ENGINE_ORG_DEFAULT });
              return;
            }
            patchSpec({ engine: value });
          }}
        >
          <SelectTrigger id="pack-web-engine" size="sm" className="w-full">
            <SelectValue>
              {(value) =>
                typeof value === 'string' && value !== ''
                  ? (engineOptions.find((option) => option.value === value)?.label ?? value)
                  : 'Auto'
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {engineOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
                {option.value === orgDefaultPrimary && (
                  <Badge
                    variant="secondary"
                    className="h-4 rounded-sm px-1.5 font-normal text-[10px]"
                  >
                    default
                  </Badge>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription className="text-[11px] leading-snug">
          Every installed version is its own option. The badged option follows the organization
          default; picking any other option pins that engine and version for this agent.
        </FieldDescription>
      </Field>
      <Field>
        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-2 rounded-md px-1 py-0.5">
            <Checkbox
              className="mt-0.5"
              id="pack-web-allow-private-network"
              checked={allowPrivateNetwork}
              onCheckedChange={(next) => patchSpec({ allowPrivateNetwork: Boolean(next) })}
            />
            <span className="text-[11px] leading-snug">Allow private network (SSRF guard off)</span>
          </div>
          <div className="flex items-start gap-2 rounded-md px-1 py-0.5">
            <Checkbox
              className="mt-0.5"
              id="pack-web-stealth"
              checked={stealth}
              disabled={selectedEngineSpec?.capabilities.stealth !== true}
              onCheckedChange={(next) => patchSpec({ stealth: Boolean(next) })}
            />
            <span className="text-[11px] leading-snug">Stealth (Obscura only)</span>
          </div>
          <div className="flex items-start gap-2 rounded-md px-1 py-0.5">
            <Checkbox
              className="mt-0.5"
              id="pack-web-headed"
              checked={headed}
              disabled={
                selectedEngineSpec !== undefined && selectedEngineSpec.capabilities.headed !== true
              }
              onCheckedChange={(next) => patchSpec({ headed: Boolean(next) })}
            />
            <span className="text-[11px] leading-snug">
              Headed window (visible browser for logins and captchas)
            </span>
          </div>
        </div>
      </Field>
      <p className="font-medium text-muted-foreground text-xs">Website logins</p>
      <WebsiteLoginAllowlist
        value={browserLoginRefs}
        processGate={processGate}
        onChange={(next) => patchSpec({ browserLoginRefs: next })}
      />
    </FieldGroup>
  );
}
