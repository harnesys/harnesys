import type {
  McpServerInfo,
  PackRegistration,
  StdioEntry,
  ToolDefinition,
  UrlEntry,
} from 'harnesys';
import {
  CapabilityHost,
  type CapabilityHostDeps,
  type CapabilityHostState,
} from './capability-host.ts';

export class CapabilityHosts {
  private readonly hosts = new Map<string, CapabilityHost>();

  constructor(private readonly deps: CapabilityHostDeps) {}

  host(orgId: string): CapabilityHost {
    let host = this.hosts.get(orgId);
    if (host === undefined) {
      host = new CapabilityHost(orgId, this.deps);
      this.hosts.set(orgId, host);
    }
    return host;
  }

  current(orgId: string): Promise<CapabilityHostState> {
    return this.host(orgId).current();
  }

  listMcp(orgId: string): Promise<McpServerInfo[]> {
    return this.host(orgId).listMcp();
  }

  applyMcp(orgId: string, serverId: string, entry: StdioEntry | UrlEntry | null): Promise<void> {
    return this.host(orgId).applyMcp(serverId, entry);
  }

  attachHostPacks(orgId: string, registrations: PackRegistration[]): void {
    this.host(orgId).attachHostPacks(registrations);
  }

  baseRegistrySnapshot(orgId: string): Map<string, ToolDefinition> {
    return this.host(orgId).baseRegistrySnapshot();
  }

  async close(orgId: string): Promise<void> {
    const host = this.hosts.get(orgId);
    if (host === undefined) {
      return;
    }
    await host.close();
    if (this.hosts.get(orgId) === host) {
      this.hosts.delete(orgId);
    }
  }

  async closeAll(): Promise<void> {
    const orgIds = [...this.hosts.keys()];
    await Promise.all(orgIds.map((orgId) => this.close(orgId)));
  }
}
