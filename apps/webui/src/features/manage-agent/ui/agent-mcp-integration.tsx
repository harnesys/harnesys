import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import {
  type IssueMcpTokenResponse,
  issueMcpToken,
  type McpTokenRecord,
  mcpTokensQuery,
  mcpTokensQueryKey,
  revokeMcpToken,
} from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { RowList } from '@/shared/ui/capability-rows';
import { ErrorNotice, ErrorNoticeAction } from '@/shared/ui/error-notice';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';
import {
  CopyField,
  IntegrationSection,
  IssuedTokenNotice,
  TokenRow,
  tokenStatusOf,
} from './agent-integration-shared';

function tokenMeta(token: McpTokenRecord): string {
  const parts = [`Created ${new Date(token.createdAt).toLocaleString()}`];
  if (token.expiresAt) {
    parts.push(`Expires ${new Date(token.expiresAt).toLocaleString()}`);
  }
  if (token.scopes.allowTools && token.scopes.allowTools.length > 0) {
    parts.push(`Allow: ${token.scopes.allowTools.join(', ')}`);
  }
  if (token.scopes.denyTools && token.scopes.denyTools.length > 0) {
    parts.push(`Deny: ${token.scopes.denyTools.join(', ')}`);
  }
  return parts.join(' · ');
}

function McpTokenList({ orgId, agentId }: { orgId: string; agentId: string }) {
  const queryClient = useQueryClient();
  const tokensQuery = useQuery(mcpTokensQuery(orgId));
  const allTokens = tokensQuery.data?.tokens ?? [];
  const ownTokens = allTokens.filter((token) => token.agentId === agentId);
  const otherCount = allTokens.length - ownTokens.length;
  const revokeMutation = useMutation({
    mutationFn: (tokenId: string) => revokeMcpToken(orgId, tokenId),
    onSuccess: (_result, tokenId) => {
      void queryClient.invalidateQueries({ queryKey: mcpTokensQueryKey(orgId) });
      toast.add({ title: 'MCP token revoked', description: tokenId });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not revoke MCP token',
        description: error instanceof Error ? error.message : String(error),
      });
    },
  });
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-medium text-xs">Issued tokens</p>
      {tokensQuery.isLoading ? (
        <p className="text-muted-foreground text-xs">Loading tokens…</p>
      ) : null}
      {tokensQuery.isError ? (
        <ErrorNotice
          title="Could not load MCP tokens"
          message={tokensQuery.error instanceof Error ? tokensQuery.error.message : undefined}
          actions={
            <ErrorNoticeAction
              icon={RefreshCwIcon}
              disabled={tokensQuery.isFetching}
              onClick={() => void tokensQuery.refetch()}
            >
              Retry
            </ErrorNoticeAction>
          }
        />
      ) : null}
      {tokensQuery.isSuccess && ownTokens.length === 0 ? (
        <p className="px-1 py-1.5 text-muted-foreground text-sm">
          No MCP tokens issued for this agent yet.
        </p>
      ) : null}
      {ownTokens.length > 0 ? (
        <RowList>
          {ownTokens.map((token) => (
            <TokenRow
              key={token.id}
              title={token.label?.trim() || 'Untitled token'}
              meta={tokenMeta(token)}
              status={tokenStatusOf(token)}
              canRevoke={token.revokedAt === null}
              revoking={revokeMutation.isPending && revokeMutation.variables === token.id}
              onRevoke={() => revokeMutation.mutate(token.id)}
              testId={`agent-mcp-token-${token.id}`}
            />
          ))}
        </RowList>
      ) : null}
      {otherCount > 0 ? (
        <p className="text-[11px] text-muted-foreground leading-snug">
          {otherCount} other {otherCount === 1 ? 'token belongs' : 'tokens belong'} to other agents
          and {otherCount === 1 ? 'is' : 'are'} managed from those agents.
        </p>
      ) : null}
    </div>
  );
}

function toolListOf(raw: string): string[] | undefined {
  const tools = [
    ...new Set(
      raw
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    ),
  ];
  return tools.length > 0 ? tools : undefined;
}

export function AgentMcpIntegration({ orgId, agentId }: { orgId: string; agentId: string }) {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [allowTools, setAllowTools] = useState('');
  const [denyTools, setDenyTools] = useState('');
  const [issued, setIssued] = useState<IssueMcpTokenResponse | null>(null);
  const issueMutation = useMutation({
    mutationFn: () => {
      const allow = toolListOf(allowTools);
      const deny = toolListOf(denyTools);
      return issueMcpToken(orgId, {
        agentId,
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(allow !== undefined || deny !== undefined
          ? {
              scopes: {
                ...(allow === undefined ? {} : { allowTools: allow }),
                ...(deny === undefined ? {} : { denyTools: deny }),
              },
            }
          : {}),
      });
    },
    onSuccess: (result) => {
      setIssued(result);
      setLabel('');
      setAllowTools('');
      setDenyTools('');
      void queryClient.invalidateQueries({ queryKey: mcpTokensQueryKey(orgId) });
      toast.add({ title: 'MCP token issued' });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not issue MCP token',
        description: error instanceof Error ? error.message : String(error),
      });
    },
  });
  const endpoint = `${window.location.origin}/api/mcp/${orgId}`;
  return (
    <IntegrationSection
      icon={<PlugIcon className="size-4" />}
      title="MCP server"
      description="Expose this agent's tools to MCP clients with a scoped bearer token."
    >
      <CopyField label="MCP endpoint URL" value={endpoint} testId="agent-mcp-endpoint" />
      <p className="text-muted-foreground text-xs leading-snug">
        Tokens start with <code className="font-mono">hmt_</code> and are scoped to this agent. Send{' '}
        <code className="font-mono">Authorization: Bearer &lt;token&gt;</code> with each request. A
        stdio bridge is available for clients that only support stdio.
      </p>
      <form
        className="flex items-end gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!issueMutation.isPending) {
            issueMutation.mutate();
          }
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-muted-foreground text-xs">Label (optional)</span>
          <Input
            value={label}
            placeholder="e.g. Desktop client"
            aria-label="MCP token label"
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <Button type="submit" size="sm" disabled={issueMutation.isPending}>
          {issueMutation.isPending ? 'Issuing…' : 'Issue token'}
        </Button>
      </form>
      <div className="grid gap-1.5 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-muted-foreground text-xs">Allow tools (optional)</span>
          <Input
            value={allowTools}
            placeholder="read_file, write_file"
            aria-label="MCP token allowed tools"
            onChange={(event) => setAllowTools(event.target.value)}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-muted-foreground text-xs">Deny tools (optional)</span>
          <Input
            value={denyTools}
            placeholder="shell_exec"
            aria-label="MCP token denied tools"
            onChange={(event) => setDenyTools(event.target.value)}
          />
        </div>
      </div>
      <p className="text-muted-foreground text-xs leading-snug">
        Leave allow empty to inherit the agent's effective tool scope; list exact names to restrict
        or unhide deferred tools. Deny always wins.
      </p>
      {issued ? (
        <IssuedTokenNotice
          token={issued.token}
          title="New MCP token"
          hint="Authorization: Bearer <token>"
          onDismiss={() => setIssued(null)}
        />
      ) : null}
      <McpTokenList orgId={orgId} agentId={agentId} />
    </IntegrationSection>
  );
}
