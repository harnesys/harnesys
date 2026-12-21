import type { Context } from 'hono';
import type { IssueAttachmentContent } from '../../application/issues/get-issue-attachment.use-case.ts';
import { IssueValidationException } from '../../domain/issue/issue.error.ts';
import { contentDisposition } from './content-disposition.ts';

export interface IssueAttachmentUpload {
  name: string;
  mediaType: string;
  bytes: Uint8Array;
}

export async function parseIssueAttachmentUpload(ctx: Context): Promise<IssueAttachmentUpload> {
  const body = await ctx.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) {
    throw new IssueValidationException('file required');
  }
  return {
    name: file.name || 'file',
    mediaType: file.type || 'application/octet-stream',
    bytes: new Uint8Array(await file.arrayBuffer()),
  };
}

export function issueAttachmentResponse(content: IssueAttachmentContent): Response {
  return new Response(new Uint8Array(content.bytes), {
    headers: {
      'Content-Type': content.mediaType || 'application/octet-stream',
      'Content-Disposition': contentDisposition(
        content.inline ? 'inline' : 'attachment',
        content.name,
      ),
    },
  });
}
