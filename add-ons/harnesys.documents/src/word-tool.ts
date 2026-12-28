import { type AddonContext, AddonError, type ToolHandler } from '@harnesys/sdk';
import {
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from 'docx';
import * as mammoth from 'mammoth';
import { fileExists, readBinaryFile, writeBinaryFile } from './files-io.ts';
import { htmlTablesToMarkdown } from './markdown.ts';

const MAX_TEXT_CHARS = 200_000;

export type WordBlock =
  | { type: 'heading'; text: string; level?: number }
  | { type: 'paragraph'; text: string; bold?: boolean }
  | { type: 'bullet'; text: string }
  | { type: 'table'; rows: string[][]; headerRow?: boolean; columnWidths?: number[] }
  | { type: 'pageBreak' };

export interface WordToolInput {
  action: 'read' | 'write';
  path: string;
  overwrite?: boolean;
  blocks?: WordBlock[];
}

export interface WordReadOutput {
  path: string;
  format: 'docx';
  content: string;
  truncated: boolean;
}

export interface WordWriteOutput {
  path: string;
  bytes: number;
  blocks: number;
  created: boolean;
}

function parseWordInput(rawInput: Record<string, unknown>): WordToolInput {
  const path = rawInput.path;
  if (typeof path !== 'string' || path.trim().length === 0) {
    throw new AddonError('invalid_params', { detail: 'path is required.' });
  }
  const action = rawInput.action;
  if (action !== 'read' && action !== 'write') {
    throw new AddonError('invalid_params', {
      detail: `Unsupported word action: ${String(action)}. Use "read" or "write".`,
    });
  }
  return {
    action,
    path,
    ...(typeof rawInput.overwrite === 'boolean' ? { overwrite: rawInput.overwrite } : {}),
    ...(Array.isArray(rawInput.blocks) ? { blocks: rawInput.blocks as WordBlock[] } : {}),
  };
}

async function readWord(ctx: AddonContext, input: WordToolInput): Promise<WordReadOutput> {
  if (input.path.toLowerCase().endsWith('.doc')) {
    throw new AddonError('invalid_params', {
      detail: 'Legacy Word .doc is not supported: save the file as .docx first.',
    });
  }
  const buffer = await readBinaryFile(ctx, input.path);
  const result = await mammoth.convertToHtml({ buffer });
  const text = htmlTablesToMarkdown(result.value);
  if (text.trim() === '') {
    throw new AddonError('invalid_params', { detail: 'DOCX contains no text content.' });
  }
  const truncated = text.length > MAX_TEXT_CHARS;
  return {
    path: input.path,
    format: 'docx',
    content: truncated ? text.slice(0, MAX_TEXT_CHARS) : text,
    truncated,
  };
}

function renderBlocks(blocks: WordBlock[]): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const level = Math.min(Math.max(block.level ?? 1, 1), 6);
        const headings = [
          HeadingLevel.HEADING_1,
          HeadingLevel.HEADING_2,
          HeadingLevel.HEADING_3,
          HeadingLevel.HEADING_4,
          HeadingLevel.HEADING_5,
          HeadingLevel.HEADING_6,
        ];
        out.push(new Paragraph({ text: block.text ?? '', heading: headings[level - 1] }));
        break;
      }
      case 'paragraph':
        out.push(
          new Paragraph({
            children: [new TextRun({ text: block.text ?? '', bold: block.bold })],
          }),
        );
        break;
      case 'bullet':
        out.push(new Paragraph({ text: block.text ?? '', bullet: { level: 0 } }));
        break;
      case 'pageBreak':
        out.push(new Paragraph({ children: [new PageBreak()] }));
        break;
      case 'table':
        out.push(renderTable(block));
        break;
      default:
        throw new AddonError('invalid_params', { detail: 'Unknown Word block type.' });
    }
  }
  return out;
}

function renderTable(block: Extract<WordBlock, { type: 'table' }>): Table {
  if (!Array.isArray(block.rows) || block.rows.length === 0) {
    throw new AddonError('invalid_params', { detail: 'Table needs at least one row.' });
  }
  const headerRow = block.headerRow !== false;
  const rows = block.rows.map(
    (cells, index) =>
      new TableRow({
        children: cells.map(
          (text) =>
            new TableCell({
              children: [
                new Paragraph({
                  children: [new TextRun({ text, bold: headerRow && index === 0 })],
                }),
              ],
            }),
        ),
      }),
  );
  return new Table({
    rows,
    ...(block.columnWidths ? { columnWidths: block.columnWidths } : {}),
  });
}

async function writeWord(ctx: AddonContext, input: WordToolInput): Promise<WordWriteOutput> {
  const blocks = input.blocks;
  if (!Array.isArray(blocks) || blocks.length === 0) {
    throw new AddonError('invalid_params', {
      detail: 'At least one block is required when action is "write".',
    });
  }
  const exists = await fileExists(ctx, input.path);
  if (exists && input.overwrite === false) {
    throw new AddonError('invalid_params', {
      detail: `File exists and overwrite is false: ${input.path}`,
    });
  }
  const document = new Document({
    sections: [{ children: renderBlocks(blocks) }],
  });
  const buffer = await Packer.toBuffer(document);
  const written = await writeBinaryFile(ctx, input.path, buffer);
  return {
    path: written.path,
    bytes: written.size,
    blocks: blocks.length,
    created: !exists,
  };
}

export const wordToolHandler: ToolHandler = async (rawInput, ctx) => {
  const input = parseWordInput(rawInput);
  return input.action === 'read' ? await readWord(ctx, input) : await writeWord(ctx, input);
};
