import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon, Share2Icon } from 'lucide-react';
import { useState } from 'react';
import {
  type A2ATokenRecord,
  a2aTokensQuery,
  a2aTokensQueryKey,
  type IssueA2ATokenResponse,
  issueA2AToken,
  revokeA2AToken,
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

function tokenMeta(token: A2ATokenRecord): string {
  const parts = [`Created ${new Date(token.createdAt).toLocaleString()}`];
  if (token.expiresAt) {
    parts.push(`Expires ${new Date(token.expiresAt).toLocaleString()}`);
  }
  if (token.capabilities.length > 0) {
    parts.push(`Capabilities: ${token.capabilities.join(', ')}`);
  }
  return parts.join(' · ');
}

function A2ATokenList({ orgId, agentId }: { orgId: string; agentId: string }) {
  const queryClient = useQueryClient();
  const tokensQuery = useQuery(a2aTokensQuery(orgId, agentId));
  const tokens = tokensQuery.data?.tokens ?? [];
  const revokeMutation = useMutation({
    mutationFn: (tokenId: string) => revokeA2AToken(orgId, agentId, tokenId),
    onSuccess: (_result, tokenId) => {
      void queryClient.invalidateQueries({ queryKey: a2aTokensQueryKey(orgId, agentId) });
      toast.add({ title: 'A2A token revoked', description: tokenId });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not revoke A2A token',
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
          title="Could not load A2A tokens"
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
      {tokensQuery.isSuccess && tokens.length === 0 ? (
        <p className="px-1 py-1.5 text-muted-foreground text-sm">
          No A2A tokens issued for this agent yet.
        </p>
      ) : null}
      {tokens.length > 0 ? (
        <RowList>
          {tokens.map((token) => (
            <TokenRow
              key={token.id}
              title={token.label?.trim() || 'Untitled token'}
              meta={tokenMeta(token)}
              status={tokenStatusOf(token)}
              canRevoke={token.revokedAt === null}
              revoking={revokeMutation.isPending && revokeMutation.variables === token.id}
              onRevoke={() => revokeMutation.mutate(token.id)}
              testId={`agent-a2a-token-${token.id}`}
            />
          ))}
        </RowList>
      ) : null}
    </div>
  );
}

export function AgentA2aIntegration({ orgId, agentId }: { orgId: string; agentId: string }) {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [issued, setIssued] = useState<IssueA2ATokenResponse | null>(null);
  const issueMutation = useMutation({
    mutationFn: () => issueA2AToken(orgId, agentId, label.trim() ? { label: label.trim() } : {}),
    onSuccess: (result) => {
      setIssued(result);
      setLabel('');
      void queryClient.invalidateQueries({ queryKey: a2aTokensQueryKey(orgId, agentId) });
      toast.add({ title: 'A2A token issued' });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not issue A2A token',
        description: error instanceof Error ? error.message : String(error),
      });
    },
  });
  const origin = window.location.origin;
  const cardUrl = `${origin}/api/a2a/${orgId}/agents/${agentId}/.well-known/agent-card.json`;
  const rpcUrl = `${origin}/api/a2a/${orgId}/agents/${agentId}`;
  return (
    <IntegrationSection
      icon={<Share2Icon className="size-4" />}
      title="A2A agent"
      description="Let other agents discover and call this agent over the A2A protocol."
    >
      <CopyField label="Agent Card URL" value={cardUrl} testId="agent-a2a-card-url" />
      <CopyField label="JSON-RPC endpoint" value={rpcUrl} testId="agent-a2a-rpc-url" />
      <p className="text-muted-foreground text-xs leading-snug">
        Tokens start with <code className="font-mono">hsa2a_</code> and are scoped to this org and
        agent, issued under your user identity. Send{' '}
        <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>. JSON-RPC 2.0
        supports <code className="font-mono">SendMessage</code>,{' '}
        <code className="font-mono">SendStreamingMessage</code>,{' '}
        <code className="font-mono">GetTask</code>, <code className="font-mono">ListTasks</code>,{' '}
        <code className="font-mono">CancelTask</code>,{' '}
        <code className="font-mono">SubscribeToTask</code>, task push-notification configs, and
        legacy slash aliases.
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
            placeholder="e.g. Partner orchestrator"
            aria-label="A2A token label"
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <Button type="submit" size="sm" disabled={issueMutation.isPending}>
          {issueMutation.isPending ? 'Issuing…' : 'Issue token'}
        </Button>
      </form>
      {issued ? (
        <IssuedTokenNotice
          token={issued.token}
          title="New A2A token"
          hint="Authorization: Bearer <token>"
          onDismiss={() => setIssued(null)}
        />
      ) : null}
      <A2ATokenList orgId={orgId} agentId={agentId} />
    </IntegrationSection>
  );
}
