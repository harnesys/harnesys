import { randomUUID } from 'node:crypto';
import type { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import type { McpAuditEvent, McpAuditSink } from './tool-host.types.ts';

export function createOrgAuditSink(audit: OrgAudit): McpAuditSink {
  return async (event: McpAuditEvent) => {
    await audit.append(event.orgId, {
      id: randomUUID(),
      at: event.at,
      actorKind: 'mcp_token',
      actorId: event.tokenId,
      viaNodeId: null,
      action: event.action === 'tool.call' ? 'mcp.tool.call' : 'mcp.skill.read',
      resource: event.resource,
      result: event.result,
    });
  };
}
