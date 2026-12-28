import {
  COMMIT_MESSAGE_DELTA_EVENT,
  COMMIT_MESSAGE_DONE_EVENT,
  type CommitMessageDelta,
} from '@harnesys/studio-shared';
import { ApiError, apiUrl } from './client';
import { type GitCheckoutScope, orgSourceGitPath, resolveGitLocation } from './git';
import { authenticatedFetch } from './session';
import { readSse } from './sse-read';

export async function generateCommitMessage(
  projectId: string,
  paths: string[],
  onDelta: (text: string) => void,
  signal?: AbortSignal,
  scope?: GitCheckoutScope,
): Promise<{ message: string }> {
  const location = await resolveGitLocation(projectId, scope);
  const response = await authenticatedFetch(
    apiUrl(orgSourceGitPath(projectId, 'generate-message')),
    {
      method: 'POST',
      headers: new Headers({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      }),
      body: JSON.stringify({ paths, ...location }),
      ...(signal ? { signal } : {}),
    },
  );
  if (!response.ok) {
    let message = response.statusText || 'Commit message generation failed';
    try {
      const body = (await response.json()) as { message?: string };
      if (body.message) {
        message = body.message;
      }
    } catch {
      // keep status text
    }
    throw new ApiError(response.status, message);
  }
  let result: { message: string } | null = null;
  for await (const frame of readSse(response)) {
    if (frame.event === COMMIT_MESSAGE_DELTA_EVENT) {
      onDelta((JSON.parse(frame.data) as CommitMessageDelta).text);
    } else if (frame.event === COMMIT_MESSAGE_DONE_EVENT) {
      result = JSON.parse(frame.data) as { message: string };
    } else if (frame.event === 'error') {
      const body = JSON.parse(frame.data) as { message?: string };
      throw new ApiError(502, body.message ?? 'Commit message generation failed');
    }
  }
  if (result === null) {
    throw new ApiError(502, 'Commit message stream ended without a result');
  }
  return result;
}
