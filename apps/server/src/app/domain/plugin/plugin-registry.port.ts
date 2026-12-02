import type { GrantClass, PluginOptionValue } from '@harnesys/contracts';
import type { PluginInstallRecord, PluginServerDisable } from './plugin.ts';

export abstract class PluginRegistryPort {
  abstract list(orgId: string): Promise<PluginInstallRecord[]>;
  abstract findByName(orgId: string, name: string): Promise<PluginInstallRecord | undefined>;
  abstract upsert(rec: PluginInstallRecord): Promise<PluginInstallRecord>;
  abstract delete(orgId: string, name: string): Promise<void>;
  abstract setGrants(
    orgId: string,
    name: string,
    classes: GrantClass[],
  ): Promise<PluginInstallRecord>;
  abstract setOption(
    orgId: string,
    name: string,
    key: string,
    value: PluginOptionValue,
  ): Promise<PluginInstallRecord>;
  abstract approveServer(orgId: string, name: string, serverId: string): Promise<void>;
  abstract approvals(orgId: string, name: string): Promise<string[]>;
  abstract setServerDisabled(
    name: string,
    serverId: string,
    orgId: string,
    disabled: boolean,
  ): Promise<void>;
  abstract isServerDisabled(name: string, serverId: string, orgId: string): Promise<boolean>;
  abstract listDisabledServers(orgId: string): Promise<PluginServerDisable[]>;
}
