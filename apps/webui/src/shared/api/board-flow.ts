import type { BoardFlow } from '@harnesys/contracts';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';

export function getBoardFlow(orgId: string, boardId: string): Promise<BoardFlow> {
  const resolved = orgId || getActiveOrgId();
  if (!resolved) {
    throw new ApiError(400, 'No active organization');
  }
  return apiJson<BoardFlow>(
    `/api/orgs/${encodeURIComponent(resolved)}/boards/${encodeURIComponent(boardId)}/flow`,
  );
}
