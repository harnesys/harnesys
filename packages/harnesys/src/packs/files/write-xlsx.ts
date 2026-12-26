import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Workbook, Worksheet } from 'exceljs';
import * as ExcelJS from 'exceljs';
import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import { yieldToEventLoop } from '../../adapters/actions/event-loop.ts';
import { fileAccessGate, resolveFileTargetAsync } from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { firstBlockingPattern } from '../../adapters/actions/path-blocklist.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { CWD_PATH_HINT } from './path-hint.ts';
import { withResolvedPathLock } from './path-lock.ts';

export interface XlsxSheetInput {
  name: string;
  rows: (string | number | boolean | null)[][];
  columnWidths?: number[];
  boldHeader?: boolean;
}

export interface WriteXlsxInput {
  path: string;
  overwrite?: boolean;
  sheets: XlsxSheetInput[];
}

export function writeXlsxTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('write_xlsx', {
    group: 'files',
    description: `Create an Excel (.xlsx) workbook with one or more sheets. Each sheet takes a 2D array of rows (strings, numbers, booleans or null); the first row is rendered bold as a header unless boldHeader is false, and optional columnWidths sets column widths in characters. Use for budgets, price lists, reports and any tabular data a human will open in Excel. ${CWD_PATH_HINT}`,
    operations: ['fs.write'],
    sideEffect: 'write',
    input: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        overwrite: { type: 'boolean' },
        sheets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              rows: { type: 'array', items: { type: 'array' } },
              columnWidths: { type: 'array', items: { type: 'number' } },
              boldHeader: { type: 'boolean' },
            },
            required: ['name', 'rows'],
          },
        },
      },
      required: ['path', 'sheets'],
    },
    gate: fileAccessGate('edit', (input) => (input as { path?: string }).path),
    async execute(input, ctx) {
      const parsed = input as WriteXlsxInput;
      if (parsed.sheets.length === 0) {
        throw new Error('At least one sheet is required.');
      }
      return withResolvedPathLock(
        ctx.cwd,
        parsed.path,
        () => resolveFileTargetAsync(ctx, parsed.path, 'edit', options),
        async (absolute) => {
          const blocking = firstBlockingPattern(absolute, blocklist);
          if (blocking) {
            throw new Error(`Path is blocked (${blocking}): ${parsed.path}`);
          }
          const file = Bun.file(absolute);
          const exists = await file.exists();
          if (exists && parsed.overwrite === false) {
            throw new Error(`File exists and overwrite is false: ${parsed.path}`);
          }
          await mkdir(path.dirname(absolute), { recursive: true });
          const temp = `${absolute}.${crypto.randomUUID().slice(0, 8)}.tmp`;
          try {
            const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
              filename: temp,
              useStyles: true,
              useSharedStrings: false,
            });
            for (const sheet of parsed.sheets) {
              await appendSheet(workbook, sheet);
            }
            await workbook.commit();
            const info = await stat(temp);
            await replaceFile(temp, absolute);
            return {
              path: parsed.path,
              bytes: info.size,
              sheets: parsed.sheets.length,
              created: !exists,
            };
          } catch (error) {
            await rm(temp, { force: true }).catch(() => {});
            throw error;
          }
        },
      );
    },
  });
}

async function appendSheet(workbook: Workbook, sheet: XlsxSheetInput): Promise<void> {
  const worksheet = workbook.addWorksheet(sheet.name);
  configureWidths(worksheet, sheet.columnWidths);
  const boldHeader = sheet.boldHeader !== false && sheet.rows.length > 0;
  for (let index = 0; index < sheet.rows.length; index += 1) {
    if (index > 0 && index % 128 === 0) {
      await yieldToEventLoop();
    }
    const values = sheet.rows[index];
    if (values === undefined) {
      continue;
    }
    const row = worksheet.addRow(values);
    if (index === 0 && boldHeader) {
      row.font = { bold: true };
    }
    row.commit();
  }
  await worksheet.commit();
  await yieldToEventLoop();
}

function configureWidths(worksheet: Worksheet, widths: number[] | undefined): void {
  if (!widths) {
    return;
  }
  widths.forEach((width, index) => {
    worksheet.getColumn(index + 1).width = width;
  });
}

async function replaceFile(source: string, target: string): Promise<void> {
  try {
    await rename(source, target);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== 'EEXIST' && code !== 'EPERM') {
      throw error;
    }
    await rm(target, { force: true });
    await rename(source, target);
  }
}
