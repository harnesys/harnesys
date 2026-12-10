import type { IssuePlacementCandidate, IssuePlacementDiagnosis } from '@harnesys/contracts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';

export async function issuePlacementDiagnosis(
  orgId: string,
  execution: IssueExecution | null,
  pending: Pick<PendingPlacementPort, 'findByRun'>,
): Promise<IssuePlacementDiagnosis | null> {
  if (!execution?.runId) {
    return null;
  }
  const row = await pending.findByRun(orgId, execution.runId);
  if (!row) {
    return {
      summary:
        execution.state === 'active' ? 'Run placed and active' : `Execution ${execution.state}`,
      profileId: execution.profileId,
      profileSource: null,
      selectedNodeId: null,
      unavailableReason: null,
      waiting: false,
      candidates: [],
    };
  }
  return {
    summary: row.lastReason,
    profileId: row.profileId,
    profileSource: null,
    selectedNodeId: null,
    unavailableReason: row.lastReason,
    waiting: true,
    candidates: parseCandidates(row.lastCandidatesJson),
  };
}

function parseCandidates(json: string): IssuePlacementCandidate[] {
  try {
    const parsed = JSON.parse(json) as IssuePlacementCandidate[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.map((item) => ({
      nodeId: String(item.nodeId),
      eligible: Boolean(item.eligible),
      reasons: Array.isArray(item.reasons) ? item.reasons.map(String) : [],
      activeClaims: typeof item.activeClaims === 'number' ? item.activeClaims : 0,
    }));
  } catch {
    return [];
  }
}
