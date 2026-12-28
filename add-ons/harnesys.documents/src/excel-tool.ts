import { type AddonContext, AddonError, type ToolHandler } from '@harnesys/sdk';
import * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { fileExists, readBinaryFile, writeBinaryFile } from './files-io.ts';
import { rowsToMarkdownTable } from './markdown.ts';

const MAX_TEXT_CHARS = 200_000;

export interface ExcelSheetInput {
  name: string;
  rows: (string | number | boolean | null)[][];
  columnWidths?: number[];
  boldHeader?: boolean;
}

export interface ExcelToolInput {
  action: 'read' | 'write';
  path: string;
  sheet?: string;
  overwrite?: boolean;
  sheets?: ExcelSheetInput[];
}

export interface ExcelReadOutput {
  path: string;
  format: 'xlsx' | 'xls';
  sheets: string[];
  content: string;
  truncated: boolean;
}

export interface ExcelWriteOutput {
  path: string;
  bytes: number;
  sheets: number;
  created: boolean;
}

function spreadsheetFormatOf(path: string): 'xlsx' | 'xls' {
  return path.toLowerCase().endsWith('.xls') ? 'xls' : 'xlsx';
}

function parseExcelInput(rawInput: Record<string, unknown>): ExcelToolInput {
  const path = rawInput.path;
  if (typeof path !== 'string' || path.trim().length === 0) {
    throw new AddonError('invalid_params', { detail: 'path is required.' });
  }
  const action = rawInput.action;
  if (action !== 'read' && action !== 'write') {
    throw new AddonError('invalid_params', {
      detail: `Unsupported excel action: ${String(action)}. Use "read" or "write".`,
    });
  }
  return {
    action,
    path,
    ...(typeof rawInput.sheet === 'string' ? { sheet: rawInput.sheet } : {}),
    ...(typeof rawInput.overwrite === 'boolean' ? { overwrite: rawInput.overwrite } : {}),
    ...(Array.isArray(rawInput.sheets) ? { sheets: rawInput.sheets as ExcelSheetInput[] } : {}),
  };
}

function addWorksheetToWorkbook(workbook: ExcelJS.Workbook, sheet: ExcelSheetInput): void {
  const worksheet = workbook.addWorksheet(sheet.name);
  if (sheet.columnWidths) {
    sheet.columnWidths.forEach((width, index) => {
      worksheet.getColumn(index + 1).width = width;
    });
  }
  const boldHeader = sheet.boldHeader !== false && sheet.rows.length > 0;
  for (let index = 0; index < sheet.rows.length; index += 1) {
    const values = sheet.rows[index];
    if (values === undefined) {
      continue;
    }
    const row = worksheet.addRow(values);
    if (index === 0 && boldHeader) {
      row.font = { bold: true };
    }
  }
}

async function readExcel(ctx: AddonContext, input: ExcelToolInput): Promise<ExcelReadOutput> {
  const buffer = await readBinaryFile(ctx, input.path);
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const allSheets = workbook.SheetNames;
  if (allSheets.length === 0) {
    throw new AddonError('invalid_params', { detail: 'Spreadsheet contains no sheets.' });
  }
  let targetSheets = allSheets;
  if (input.sheet !== undefined && input.sheet.trim().length > 0) {
    if (!allSheets.includes(input.sheet)) {
      throw new AddonError('not_found', {
        detail: `Sheet "${input.sheet}" not found in "${input.path}". Available sheets: ${allSheets.join(', ')}`,
      });
    }
    targetSheets = [input.sheet];
  }
  const parts: string[] = [];
  for (const sheetName of targetSheets) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) {
      continue;
    }
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
    });
    parts.push(`## Sheet: ${sheetName}\n\n${rowsToMarkdownTable(rows)}`);
  }
  const text = parts.join('\n\n').trim();
  if (text === '') {
    throw new AddonError('invalid_params', { detail: 'Spreadsheet contains no data.' });
  }
  const truncated = text.length > MAX_TEXT_CHARS;
  return {
    path: input.path,
    format: spreadsheetFormatOf(input.path),
    sheets: targetSheets,
    content: truncated ? text.slice(0, MAX_TEXT_CHARS) : text,
    truncated,
  };
}

async function writeExcel(ctx: AddonContext, input: ExcelToolInput): Promise<ExcelWriteOutput> {
  const sheets = input.sheets;
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new AddonError('invalid_params', {
      detail: 'At least one sheet is required when action is "write".',
    });
  }
  const exists = await fileExists(ctx, input.path);
  if (exists && input.overwrite === false) {
    throw new AddonError('invalid_params', {
      detail: `File exists and overwrite is false: ${input.path}`,
    });
  }
  const workbook = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    addWorksheetToWorkbook(workbook, sheet);
  }
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const written = await writeBinaryFile(ctx, input.path, buffer);
  return {
    path: written.path,
    bytes: written.size,
    sheets: sheets.length,
    created: !exists,
  };
}

export const excelToolHandler: ToolHandler = async (rawInput, ctx) => {
  const input = parseExcelInput(rawInput);
  return input.action === 'read' ? await readExcel(ctx, input) : await writeExcel(ctx, input);
};
