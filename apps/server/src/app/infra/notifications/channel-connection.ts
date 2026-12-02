import { BindingRepositoryPort } from '../../domain/addons/ports/binding-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';

export type ChannelConnectionState = 'connected' | 'disabled' | 'unbound';

export async function channelConnectionState(
  orgId: string,
  addonId: string,
  connection: string | undefined,
  orgAddons: OrgAddonRepositoryPort,
  bindings: BindingRepositoryPort,
): Promise<ChannelConnectionState> {
  const addon = await orgAddons.find(orgId, addonId);
  if (addon === null || !addon.enabled) {
    return 'disabled';
  }
  if (connection === undefined) {
    return 'connected';
  }
  return (await bindings.accountsFor(orgId, addonId, connection)).length > 0
    ? 'connected'
    : 'unbound';
}

export function channelConnectionFix(
  addonId: string,
  connection: string | undefined,
  state: Exclude<ChannelConnectionState, 'connected'>,
): string {
  if (state === 'disabled') {
    return `add-on ${addonId} is not enabled; enable it in Settings -> Add-ons -> ${addonId}`;
  }
  return `no account is connected to ${addonId} for connection "${String(
    connection,
  )}"; connect it in Settings -> Add-ons -> ${addonId} -> Connections -> ${String(connection)}`;
}
