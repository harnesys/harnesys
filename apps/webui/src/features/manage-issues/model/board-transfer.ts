import {
  BOARD_TRANSFER_VERSION_V2,
  type BoardImportMapping,
  type BoardTransferDocument,
  BoardTransferDocumentSchema,
  type BoardTransferWorkflowSnapshot,
  type ImportIssueBoardBody,
} from '@harnesys/contracts';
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

export function boardTransferVersion(document: BoardTransferDocument): 1 | 2 {
  return document.version;
}

export function boardTransferWorkflows(
  document: BoardTransferDocument,
): BoardTransferWorkflowSnapshot[] {
  return document.version === BOARD_TRANSFER_VERSION_V2 ? document.workflows : [];
}

/** Shapes one parsed export (v1 or v2) into the import request body. */
export function boardTransferImportBody(
  document: BoardTransferDocument,
  mapping: BoardImportMapping,
  name?: string,
): ImportIssueBoardBody {
  const workflows = boardTransferWorkflows(document);
  return {
    board: document.board,
    ...(workflows.length > 0 ? { workflows } : {}),
    ...(name === undefined ? {} : { name }),
    mapping,
  };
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
