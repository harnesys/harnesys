import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseAddonManifest,
  RouteDescriptorSchema,
  ToolPackDescriptorSchema,
  ViewerDescriptorSchema,
} from '@harnesys/sdk';
import { createFakeHost } from '@harnesys/sdk/testing';
import * as ExcelJS from 'exceljs';
import * as mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type { ExcelReadOutput, ExcelWriteOutput } from './excel-tool.ts';
import { addon } from './index.ts';
import { htmlTablesToMarkdown } from './markdown.ts';
import type { WordReadOutput, WordWriteOutput } from './word-tool.ts';

const ADDON_ROOT = join(import.meta.dir, '..');
const MANIFEST_JSON = JSON.parse(readFileSync(join(ADDON_ROOT, 'addon.json'), 'utf8'));

function createTestHost(files: Record<string, string> = {}) {
  const manifest = parseAddonManifest(MANIFEST_JSON);
  return createFakeHost({
    definition: addon,
    manifest,
    grants: [{ id: 'files.read' }, { id: 'files.write' }],
    files,
  });
}

describe('harnesys.documents manifest', () => {
  test('parses cleanly and declares tool-pack, binary read-only viewer, and route', () => {
    const manifest = parseAddonManifest(MANIFEST_JSON);
    expect(manifest.id).toBe('harnesys.documents');
    expect(manifest.activation).toBe('lazy');
    expect(manifest.permissions.map((p) => p.id)).toEqual(['files.read', 'files.write']);

    const pack = manifest.contributions.find((c) => c.family === 'tool-pack');
    const viewer = manifest.contributions.find((c) => c.family === 'viewer');
    const route = manifest.contributions.find((c) => c.family === 'route');
    expect(pack).toBeDefined();
    expect(viewer).toBeDefined();
    expect(route).toBeDefined();

    const parsedPack = ToolPackDescriptorSchema.parse(pack?.descriptor);
    expect(parsedPack.name).toBe('documents');
    expect(parsedPack.tools.map((t) => t.name)).toEqual(['excel', 'word']);
    for (const tool of parsedPack.tools) {
      expect(tool.operations).toEqual({ read: ['fs.read'], write: ['fs.write'] });
      expect(tool.pathField).toBe('path');
    }

    const parsedViewer = ViewerDescriptorSchema.parse(viewer?.descriptor);
    expect(parsedViewer.mode).toBe('view');
    expect(parsedViewer.encoding).toBe('base64');
    expect(parsedViewer.extensions).toEqual(['.docx', '.xlsx', '.xls']);

    const parsedRoute = RouteDescriptorSchema.parse(route?.descriptor);
    expect(parsedRoute.method).toBe('GET');
    expect(parsedRoute.path).toBe('/viewer');
  });
});

describe('documents_excel tool', () => {
  test('writes a multi-sheet .xlsx workbook and reads all sheets or a single sheet', async () => {
    const files: Record<string, string> = {};
    const host = createTestHost(files);
    try {
      const writeCall = await host.callTool('documents', 'excel', {
        action: 'write',
        path: 'reports/budget.xlsx',
        sheets: [
          {
            name: 'Budget',
            rows: [
              ['item', 'qty', 'price'],
              ['coffee', 2, 3.5],
              ['tea', 1, 2.8],
            ],
            columnWidths: [20, 8, 10],
          },
          {
            name: 'Summary',
            rows: [
              ['metric', 'value'],
              ['items', 3],
            ],
            boldHeader: false,
          },
        ],
      });
      const writeResult = writeCall.output as ExcelWriteOutput;
      expect(writeResult.created).toBe(true);
      expect(writeResult.sheets).toBe(2);
      expect(writeResult.bytes).toBeGreaterThan(0);

      const savedBase64 = files['reports/budget.xlsx'];
      expect(savedBase64).toBeDefined();
      const workbook = new ExcelJS.Workbook();
      const savedBytes = Buffer.from(savedBase64 ?? '', 'base64');
      await workbook.xlsx.load(
        savedBytes.buffer.slice(
          savedBytes.byteOffset,
          savedBytes.byteOffset + savedBytes.byteLength,
        ),
      );
      expect(workbook.worksheets.map((s) => s.name)).toEqual(['Budget', 'Summary']);
      expect(workbook.getWorksheet('Budget')?.getRow(1).font?.bold).toBe(true);
      expect(workbook.getWorksheet('Budget')?.getColumn(1).width).toBe(20);
      expect(workbook.getWorksheet('Summary')?.getRow(1).font?.bold).toBeFalsy();

      const readAll = (
        await host.callTool('documents', 'excel', {
          action: 'read',
          path: 'reports/budget.xlsx',
        })
      ).output as ExcelReadOutput;
      expect(readAll.format).toBe('xlsx');
      expect(readAll.sheets).toEqual(['Budget', 'Summary']);
      expect(readAll.content).toContain('## Sheet: Budget');
      expect(readAll.content).toContain('| coffee | 2 | 3.5 |');
      expect(readAll.content).toContain('## Sheet: Summary');
      expect(readAll.content).toContain('| items | 3 |');

      const readOne = (
        await host.callTool('documents', 'excel', {
          action: 'read',
          path: 'reports/budget.xlsx',
          sheet: 'Summary',
        })
      ).output as ExcelReadOutput;
      expect(readOne.sheets).toEqual(['Summary']);
      expect(readOne.content).toContain('## Sheet: Summary');
      expect(readOne.content).not.toContain('## Sheet: Budget');

      await expect(
        host.callTool('documents', 'excel', {
          action: 'read',
          path: 'reports/budget.xlsx',
          sheet: 'Nonexistent',
        }),
      ).rejects.toThrow(/Available sheets: Budget, Summary/);

      await expect(
        host.callTool('documents', 'excel', {
          action: 'write',
          path: 'reports/budget.xlsx',
          overwrite: false,
          sheets: [{ name: 'Data', rows: [['a']] }],
        }),
      ).rejects.toThrow(/overwrite is false/);

      await expect(
        host.callTool('documents', 'excel', {
          action: 'write',
          path: 'reports/empty.xlsx',
          sheets: [],
        }),
      ).rejects.toThrow(/At least one sheet/);
    } finally {
      host.close();
    }
  });

  test('trims cell values and detects legacy .xls format on read', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      [' Carretera ', ' $3.00 '],
      [' Hotel ', ' $9.00 '],
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Padded');
    const bytes = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const host = createTestHost({ 'legacy.xls': bytes.toString('base64') });
    try {
      const read = (
        await host.callTool('documents', 'excel', {
          action: 'read',
          path: 'legacy.xls',
        })
      ).output as ExcelReadOutput;
      expect(read.format).toBe('xls');
      expect(read.content).toContain('| Carretera | $3.00 |');
      expect(read.content).toContain('| Hotel | $9.00 |');
    } finally {
      host.close();
    }
  });
});

describe('documents_word tool', () => {
  test('writes a structured .docx document and reads it back as text/Markdown', async () => {
    const files: Record<string, string> = {};
    const host = createTestHost(files);
    try {
      const writeResult = (
        await host.callTool('documents', 'word', {
          action: 'write',
          path: 'docs/proposal.docx',
          blocks: [
            { type: 'heading', text: 'Proposal', level: 1 },
            { type: 'paragraph', text: 'Introduction paragraph' },
            { type: 'bullet', text: 'First point' },
            {
              type: 'table',
              rows: [
                ['ITEM', 'QTY'],
                ['Books', '3'],
              ],
            },
            { type: 'pageBreak' },
            { type: 'paragraph', text: 'Closing note', bold: true },
          ],
        })
      ).output as WordWriteOutput;

      expect(writeResult.created).toBe(true);
      expect(writeResult.blocks).toBe(6);
      expect(writeResult.bytes).toBeGreaterThan(0);

      const savedBase64 = files['docs/proposal.docx'];
      const htmlResult = await mammoth.convertToHtml({
        buffer: Buffer.from(savedBase64 ?? '', 'base64'),
      });
      expect(htmlResult.value).toContain('<h1>Proposal</h1>');
      expect(htmlResult.value).toContain('Introduction paragraph');

      const readResult = (
        await host.callTool('documents', 'word', {
          action: 'read',
          path: 'docs/proposal.docx',
        })
      ).output as WordReadOutput;
      expect(readResult.format).toBe('docx');
      expect(readResult.content).toContain('Proposal');
      expect(readResult.content).toContain('Introduction paragraph');
      expect(readResult.content).toContain('- First point');
      expect(readResult.content).toContain('| ITEM | QTY |');
      expect(readResult.content).toContain('| Books | 3 |');
      expect(readResult.content).toContain('Closing note');

      await expect(
        host.callTool('documents', 'word', {
          action: 'write',
          path: 'docs/proposal.docx',
          overwrite: false,
          blocks: [{ type: 'paragraph', text: 'again' }],
        }),
      ).rejects.toThrow(/overwrite is false/);

      await expect(
        host.callTool('documents', 'word', {
          action: 'write',
          path: 'docs/empty.docx',
          blocks: [],
        }),
      ).rejects.toThrow(/At least one block/);

      await expect(
        host.callTool('documents', 'word', {
          action: 'read',
          path: 'docs/legacy.doc',
        }),
      ).rejects.toThrow(/Legacy Word \.doc/);
    } finally {
      host.close();
    }
  });

  test('htmlTablesToMarkdown preserves nested lists and skips footnote markers', () => {
    const nested = '<ol><li>One<ol><li>Two<ol><li>Three</li></ol></li></ol></li></ol>';
    expect(htmlTablesToMarkdown(nested)).toContain('- One\n- Two\n- Three');
    const footnote =
      '<p>Body text<sup><a href="#fn">1</a></sup></p><ol><li id="footnote-1">Footnotes appear here.</li></ol>';
    expect(htmlTablesToMarkdown(footnote)).not.toContain('- Footnotes appear');
    expect(htmlTablesToMarkdown(footnote)).toContain('Footnotes appear here.');
  });
});
