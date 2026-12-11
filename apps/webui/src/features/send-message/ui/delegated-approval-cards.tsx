import type {
  ApprovalDecisionScope,
  ApprovalOption,
  ApprovalPublic,
  ApprovalRule,
  ApprovalToolContext,
  FileApprovalContext,
} from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { approvalsScopeKey, decideInbox } from '@/entities/approval';
import { InboxCard } from '@/features/manage-inbox/ui/inbox-card';
import { useOrgId } from '@/shared/config/location';
import type { PendingHitl } from '../model/pending-hitl';
import { ConfirmCard } from './hitl-confirm-card';
import { FileConfirmCard, isFileToolAsk, ShellConfirmCard } from './hitl-shell-confirm';

export function delegatedApprovalsOf(
  approvals: readonly ApprovalPublic[],
  threadId: string,
): ApprovalPublic[] {
  return approvals.filter(
    (approval) =>
      approval.threadId === threadId &&
      approval.status === 'pending' &&
      approval.kind !== 'agent_change',
  );
}

export function DelegatedApprovalCards({ approvals }: { approvals: readonly ApprovalPublic[] }) {
  return (
    <div className="flex flex-col gap-2">
      {approvals.map((approval) => (
        <DelegatedApprovalCard key={approval.id} approval={approval} />
      ))}
    </div>
  );
}

function DelegatedApprovalCard({ approval }: { approval: ApprovalPublic }) {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  const pending = pendingFromApproval(approval);
  const decide = async (payload: Record<string, unknown>): Promise<void> => {
    await decideInbox(orgId, approval.id, approvalDecisionOf(payload));
    await queryClient.invalidateQueries({ queryKey: approvalsScopeKey(orgId) });
  };
  if (isFileToolAsk(pending.tool?.name)) {
    return <FileConfirmCard pending={pending} threadId={threadIdOf(approval)} decide={decide} />;
  }
  if (pending.tool?.name === 'shell') {
    return <ShellConfirmCard pending={pending} threadId={threadIdOf(approval)} decide={decide} />;
  }
  if (pending.tool !== undefined) {
    return <ConfirmCard pending={pending} threadId={threadIdOf(approval)} decide={decide} />;
  }
  return <InboxCard approval={approval} />;
}

function pendingFromApproval(approval: ApprovalPublic): PendingHitl {
  const tool = approval.context.tool;
  const file = approval.context.file;
  const toolName = toolNameOf(tool, file);
  const input = toolInputOf(tool, file);
  return {
    askId: approval.interruptId,
    runId: approval.runId,
    schema: {},
    source: approval.context.source,
    prompt: approval.question,
    ...(approval.context.delegated === undefined
      ? {}
      : { agentName: approval.context.delegated.name }),
    ...(toolName === undefined
      ? {}
      : {
          tool: {
            name: toolName,
            input,
            toolCallId: approval.id,
            ...(file === undefined
              ? {}
              : {
                  subject: {
                    file: {
                      path: file.canonicalPath,
                      action: file.action,
                    },
                  },
                }),
          },
        }),
  };
}

function approvalDecisionOf(payload: Record<string, unknown>): {
  decision: ApprovalOption;
  surface: 'web';
  note?: string;
  rule?: ApprovalRule;
  scope?: ApprovalDecisionScope;
} {
  const approved = payload.approved === true;
  const scope = scopeOf(payload.scope);
  const rule = ruleOf(payload.rule);
  const note =
    typeof payload.reason === 'string' && payload.reason !== '' ? payload.reason : undefined;
  return {
    decision: approved ? approveDecisionOf(scope) : 'deny',
    surface: 'web',
    ...(note === undefined ? {} : { note }),
    ...(rule === undefined ? {} : { rule }),
    ...(scope === undefined ? {} : { scope }),
  };
}

function toolNameOf(
  tool: ApprovalToolContext | undefined,
  file: FileApprovalContext | undefined,
): string | undefined {
  if (tool?.name !== undefined) {
    return tool.name;
  }
  if (file === undefined) {
    return undefined;
  }
  return file.action === 'edit' ? 'edit_file' : 'read_file';
}

function toolInputOf(
  tool: ApprovalToolContext | undefined,
  file: FileApprovalContext | undefined,
): Record<string, unknown> {
  if (file !== undefined) {
    return { path: file.requestedPath };
  }
  if (tool?.command !== undefined) {
    return { command: tool.command };
  }
  return {};
}

function approveDecisionOf(scope: ApprovalDecisionScope | undefined): ApprovalOption {
  return scope === 'once' ? 'approve_once' : 'approve';
}

function scopeOf(value: unknown): ApprovalDecisionScope | undefined {
  return value === 'once' || value === 'run' || value === 'always' ? value : undefined;
}

function ruleOf(value: unknown): ApprovalRule | undefined {
  return value !== null && typeof value === 'object' ? (value as ApprovalRule) : undefined;
}

function threadIdOf(approval: ApprovalPublic): string {
  return approval.threadId ?? '';
}
