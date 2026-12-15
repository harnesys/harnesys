import type { ApprovalDecisionScope, ApprovalOption, ApprovalRule } from '@harnesys/contracts';
import { useState } from 'react';
import type { InboxApprovalRecord } from '@/entities/approval';
import { confirmDecision } from './approval-confirm';
import { useApprovalDecide } from './use-approvals';

export function useApprovalDecision(
  approval: InboxApprovalRecord,
  options: { confirm?: boolean } = {},
) {
  const decide = useApprovalDecide();
  const [note, setNote] = useState('');
  const skipConfirm = options.confirm === false;
  const decideWith = async (
    decision: ApprovalOption,
    rule?: ApprovalRule,
    extend?: number,
    scope?: ApprovalDecisionScope,
  ) => {
    if (!skipConfirm) {
      const confirmed = await confirmDecision(approval, decision);
      if (!confirmed) {
        return;
      }
    }
    decide.mutate({
      approval,
      body: {
        decision,
        surface: 'web',
        ...(note.trim() === '' ? {} : { note: note.trim() }),
        ...(rule === undefined ? {} : { rule }),
        ...(extend === undefined ? {} : { extend }),
        ...(scope === undefined ? {} : { scope }),
      },
    });
    setNote('');
  };
  return { note, setNote, busy: decide.isPending, decideWith };
}
