import { useQuery } from '@tanstack/react-query';
import { getActiveOrgId } from '@/shared/api/active-org';
import { hostsQuery } from '@/shared/api/hosts';
import type { SourceCapabilities } from '@/shared/api/sources';
import { useOrgId } from '@/shared/config/location';

function missingCapabilities(capabilities: SourceCapabilities): string[] {
  return [
    capabilities.git ? null : 'Git',
    capabilities.lsp ? null : 'LSP',
    capabilities.knowledge ? null : 'knowledge indexing',
    capabilities.agentRuns ? null : 'agent runs',
  ].filter((item): item is string => item !== null);
}

export function SourceHostCapabilityNotice({
  connectionId,
  capabilities,
}: {
  connectionId?: string;
  capabilities: SourceCapabilities;
}) {
  const orgId = useOrgId() ?? getActiveOrgId() ?? '';
  const { data: hosts = [] } = useQuery({
    ...hostsQuery(orgId),
    enabled: Boolean(orgId && connectionId),
  });
  if (!connectionId) {
    return null;
  }
  const host = hosts.find((item) => item.connection?.id === connectionId);
  const hostName = host?.name ?? 'the host';
  const missing = missingCapabilities(capabilities);
  if (missing.length === 0) {
    return null;
  }
  return (
    <p className="text-muted-foreground text-sm" data-testid="source-ssh-capability-notice">
      {missing.join(', ')} unavailable for this source. Make {hostName} a fleet node to enable.
    </p>
  );
}
