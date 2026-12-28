import type { ProxyRequest } from '@harnesys/contracts';

export abstract class FleetContentProxyPort {
  abstract requestProxy(orgId: string, nodeId: string, request: ProxyRequest): Promise<Response>;
}
