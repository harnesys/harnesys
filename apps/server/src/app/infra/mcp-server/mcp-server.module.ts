import { type DynamicModule, Module, type Provider } from '@harnesys/brix';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { createOrgAuditSink } from './audit-sink.ts';
import { ScopedTokenStore } from './scoped-token.ts';
import {
  createOrgMcpToolHost,
  McpOrgToolHostPort,
  McpToolHost,
  UnavailableMcpOrgToolHostPort,
} from './tool-host.ts';
import type { McpAuditSink } from './tool-host.types.ts';

export const MCP_AUDIT_SINK = 'MCP_AUDIT_SINK';

export interface McpServerModuleOptions {
  /** Override the org runtime bridge (`{ provide: McpOrgToolHostPort, useClass/useFactory: ... }`). */
  toolHostPort?: Provider;
  /** Optional override for the audit sink callback provider. */
  auditSink?: Provider;
}

@Module({
  providers: [
    ScopedTokenStore,
    {
      provide: MCP_AUDIT_SINK,
      useFactory: (audit: OrgAudit): McpAuditSink => createOrgAuditSink(audit),
      inject: [OrgAudit],
    },
    { provide: McpOrgToolHostPort, useClass: UnavailableMcpOrgToolHostPort },
    {
      provide: McpToolHost,
      useFactory: (port: McpOrgToolHostPort, audit: McpAuditSink): McpToolHost =>
        createOrgMcpToolHost({ port, audit }),
      inject: [McpOrgToolHostPort, MCP_AUDIT_SINK],
    },
  ],
  exports: [ScopedTokenStore, McpToolHost, McpOrgToolHostPort],
})
export class McpServerModule {
  static register(options: McpServerModuleOptions = {}): DynamicModule {
    return {
      module: McpServerModule,
      providers: [
        ...(options.toolHostPort === undefined ? [] : [options.toolHostPort]),
        ...(options.auditSink === undefined ? [] : [options.auditSink]),
      ],
    };
  }
}
