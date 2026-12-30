import { ChevronDownIcon } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsField } from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';
import {
  HOST_PROTECTION_ITEMS,
  type HostProtectionFields,
  pathListError,
  SANDBOX_ENV_ITEMS,
  SANDBOX_FALLBACK_ITEMS,
  SANDBOX_NETWORK_ITEMS,
} from './profile-sandbox-fields';

export function ProfileHostProtection({
  profileId,
  isolation,
  fields,
  onChange,
}: {
  profileId: string;
  isolation: 'host' | 'container';
  fields: HostProtectionFields;
  onChange: (fields: HostProtectionFields) => void;
}) {
  if (isolation !== 'host') {
    return null;
  }
  const os = fields.mode === 'os';
  return (
    <>
      <SettingsField
        label="Host protection"
        htmlFor={`profile-host-protection-${profileId}`}
        description={hostProtectionDescription(fields.mode)}
      >
        <Select
          items={[...HOST_PROTECTION_ITEMS]}
          value={fields.mode}
          onValueChange={(value) => {
            if (value === 'off' || value === 'os') {
              onChange({ ...fields, mode: value });
            }
          }}
        >
          <SelectTrigger
            id={`profile-host-protection-${profileId}`}
            className="w-full"
            size="sm"
            data-testid="fleet-profile-host-protection"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HOST_PROTECTION_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      {os ? <OsSandboxFields profileId={profileId} fields={fields} onChange={onChange} /> : null}
    </>
  );
}

function OsSandboxFields({
  profileId,
  fields,
  onChange,
}: {
  profileId: string;
  fields: HostProtectionFields;
  onChange: (fields: HostProtectionFields) => void;
}) {
  const writeError = pathListError(fields.writePathsText);
  const readError = pathListError(fields.readPathsText);
  const advancedOpen = fields.writePathsText.trim() !== '' || fields.readPathsText.trim() !== '';
  return (
    <>
      <SettingsField
        label="Network"
        htmlFor={`profile-sandbox-network-${profileId}`}
        description="Blocked stops subprocess sockets. fetch, web_search, and browser still run through Harnesys and ask for unknown hosts."
      >
        <Select
          items={[...SANDBOX_NETWORK_ITEMS]}
          value={fields.network}
          onValueChange={(value) => {
            if (value === 'deny' || value === 'allow') {
              onChange({ ...fields, network: value });
            }
          }}
        >
          <SelectTrigger
            id={`profile-sandbox-network-${profileId}`}
            className="w-full"
            size="sm"
            data-testid="fleet-profile-sandbox-network"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SANDBOX_NETWORK_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      <SettingsField
        label="Environment"
        htmlFor={`profile-sandbox-env-${profileId}`}
        description="Minimal keeps PATH, HOME, LANG, and TERM only."
      >
        <Select
          items={[...SANDBOX_ENV_ITEMS]}
          value={fields.env}
          onValueChange={(value) => {
            if (value === 'whitelist' || value === 'inherit') {
              onChange({ ...fields, env: value });
            }
          }}
        >
          <SelectTrigger
            id={`profile-sandbox-env-${profileId}`}
            className="w-full"
            size="sm"
            data-testid="fleet-profile-sandbox-env"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SANDBOX_ENV_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      <SettingsField
        label="If sandbox tools are missing"
        htmlFor={`profile-sandbox-fallback-${profileId}`}
        description="Stop the run is fail-closed."
      >
        <Select
          items={[...SANDBOX_FALLBACK_ITEMS]}
          value={fields.allowFallback ? 'continue' : 'stop'}
          onValueChange={(value) => {
            if (value === 'stop' || value === 'continue') {
              onChange({ ...fields, allowFallback: value === 'continue' });
            }
          }}
        >
          <SelectTrigger
            id={`profile-sandbox-fallback-${profileId}`}
            className="w-full"
            size="sm"
            data-testid="fleet-profile-sandbox-fallback"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SANDBOX_FALLBACK_ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      <Collapsible
        defaultOpen={advancedOpen}
        className="border-border/40 border-b py-2 last:border-b-0"
      >
        <CollapsibleTrigger className="flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground">
          <ChevronDownIcon className="size-3.5" />
          Advanced
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-2 pt-2">
          <SettingsField
            label="Extra write paths"
            htmlFor={`profile-sandbox-write-${profileId}`}
            description="One path per line. Workspace and temp are always writable."
            error={writeError}
            wide
          >
            <Textarea
              id={`profile-sandbox-write-${profileId}`}
              className="min-h-20 font-mono text-xs"
              value={fields.writePathsText}
              onChange={(event) => onChange({ ...fields, writePathsText: event.target.value })}
              placeholder="/extra/writable"
            />
          </SettingsField>
          <SettingsField
            label="Extra read paths"
            htmlFor={`profile-sandbox-read-${profileId}`}
            description="One path per line."
            error={readError}
            wide
          >
            <Textarea
              id={`profile-sandbox-read-${profileId}`}
              className="min-h-20 font-mono text-xs"
              value={fields.readPathsText}
              onChange={(event) => onChange({ ...fields, readPathsText: event.target.value })}
              placeholder="/extra/readable"
            />
          </SettingsField>
        </CollapsibleContent>
      </Collapsible>
    </>
  );
}

function hostProtectionDescription(mode: 'off' | 'os'): string {
  if (mode === 'os') {
    return 'macOS seatbelt / Linux bubblewrap; writes limited to the workspace and temp.';
  }
  return 'Agent processes run as the Harnesys user on this machine.';
}
