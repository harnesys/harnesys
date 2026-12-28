import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FileAccessPolicy } from '../../ports/file-access.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { detectDocumentFormat, extractFileTextTool } from './extract-file-text.ts';

const allowAll: FileAccessPolicy = () => ({ decision: 'allow' });

let root: string;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'harnesys-extract-text-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function ctx(cwd: string): ToolContext {
  return { cwd, paths: { allow: [], threadDir: path.join(cwd, 'thread') }, fileAccess: allowAll };
}

function writeFixture(name: string, bytes: Uint8Array | string): string {
  const target = path.join(root, name);
  writeFileSync(target, bytes);
  return target;
}

function pdfEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function makeTextPdf(text: string): Uint8Array {
  const content = `BT /F1 12 Tf 72 720 Td (${pdfEscape(text)}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

describe('detectDocumentFormat', () => {
  test('maps mime first, then extension for PDF and CSV only', () => {
    expect(detectDocumentFormat('application/pdf', 'a.bin')).toBe('pdf');
    expect(detectDocumentFormat('text/csv', 'a.bin')).toBe('csv');
    expect(detectDocumentFormat('', 'a.PDF')).toBe('pdf');
    expect(detectDocumentFormat('', 'data.CSV')).toBe('csv');
    expect(
      detectDocumentFormat(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'a.bin',
      ),
    ).toBeUndefined();
    expect(detectDocumentFormat('', 'report.docx')).toBeUndefined();
    expect(detectDocumentFormat('', 'sheet.xlsx')).toBeUndefined();
    expect(detectDocumentFormat('', 'legacy.xls')).toBeUndefined();
    expect(detectDocumentFormat('application/octet-stream', 'photo.png')).toBeUndefined();
    expect(detectDocumentFormat('', 'noext')).toBeUndefined();
  });
});

describe('extract_file_text tool', () => {
  test('extracts text from a PDF with a text layer', async () => {
    writeFixture('invoice.pdf', makeTextPdf('Invoice total: 42 EUR'));
    const def = extractFileTextTool();
    const result = (await def.execute({ path: path.join(root, 'invoice.pdf') }, ctx(root))) as {
      format: string;
      content: string;
      truncated: boolean;
    };
    expect(result.format).toBe('pdf');
    expect(result.content).toContain('Invoice total: 42 EUR');
    expect(result.truncated).toBe(false);
  });

  test('fails with a clear error on an empty (image-only) PDF', async () => {
    const emptyPdf = makeTextPdf('');
    writeFixture('scan.pdf', emptyPdf);
    const def = extractFileTextTool();
    await expect(def.execute({ path: path.join(root, 'scan.pdf') }, ctx(root))).rejects.toThrow(
      /no text layer/,
    );
  });

  test('extracts CSV as a Markdown table and rejects unsupported types', async () => {
    writeFixture('expenses.csv', 'item,amount\nrent,1200\nfood,300');
    const def = extractFileTextTool();
    const result = (await def.execute({ path: path.join(root, 'expenses.csv') }, ctx(root))) as {
      format: string;
      content: string;
    };
    expect(result.format).toBe('csv');
    expect(result.content).toContain('| item | amount |');
    expect(result.content).toContain('| rent | 1200 |');
    expect(result.content).toContain('| food | 300 |');

    const txt = writeFixture('notes.txt', 'just text');
    await expect(def.execute({ path: txt }, ctx(root))).rejects.toThrow(
      /not a supported document format[\s\S]*file_read_image/,
    );
    const doc = writeFixture('legacy.doc', 'not really a doc');
    await expect(def.execute({ path: doc }, ctx(root))).rejects.toThrow(/Legacy Word \.doc/);
    await expect(def.execute({ path: path.join(root, 'missing.pdf') }, ctx(root))).rejects.toThrow(
      'File not found',
    );
  });

  test('hints the Documents add-on when invoked on .docx, .xlsx, or .xls files', async () => {
    const def = extractFileTextTool();
    expect(def.description).toContain('Documents add-on');

    for (const name of ['contract.docx', 'report.xlsx', 'legacy.xls']) {
      const target = writeFixture(name, 'placeholder');
      await expect(def.execute({ path: target }, ctx(root))).rejects.toThrow(
        /Documents add-on[\s\S]*documents_word[\s\S]*documents_excel/,
      );
    }
  });
});
