import { type BoardTransferDocument, BoardTransferDocumentSchema } from '@harnesys/contracts';
import { exportIssueBoardDocument } from '@/shared/api';
import { downloadJson } from '@/shared/lib/download-json';

export function parseBoardTransferFile(text: string): BoardTransferDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }
  const parsed = BoardTransferDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue && issue.path.length > 0 ? issue.path.join('.') : 'file';
    throw new Error(
      `The selected file is not a Harnesys board export (${path}: ${issue?.message ?? 'invalid format'}).`,
    );
  }
  return parsed.data;
}

export async function downloadBoardExportFile(
  orgId: string,
  boardId: string,
  boardName: string,
): Promise<BoardTransferDocument> {
  const document = await exportIssueBoardDocument(orgId, boardId);
  downloadJson(`${boardFileSlug(boardName)}.board.json`, document);
  return document;
}

function boardFileSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : 'board';
}
