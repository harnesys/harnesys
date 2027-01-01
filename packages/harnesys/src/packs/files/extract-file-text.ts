import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import { yieldToEventLoop } from '../../adapters/actions/event-loop.ts';
import { fileAccessGate, resolveFileTargetAsync } from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { firstBlockingPattern } from '../../adapters/actions/path-blocklist.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { largeCsvRows } from './csv-records.ts';
import { CWD_PATH_HINT } from './path-hint.ts';

const MAX_TEXT_CHARS = 200_000;

const FORMAT_BY_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'text/csv': 'csv',
};

const FORMAT_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'pdf',
  '.csv': 'csv',
};

const DOCUMENTS_ADDON_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

const DOCUMENTS_ADDON_EXTENSIONS = new Set(['.docx', '.xlsx', '.xls']);

const SUPPORTED_FORMATS = 'PDF (.pdf), CSV (.csv)';
const DOCUMENTS_ADDON_HINT =
  'Word (.docx) and Excel (.xlsx, .xls) files are handled by the optional Documents add-on (tools: documents_word, documents_excel). Enable the Documents add-on for this organization to work with Office documents.';
const UNSUPPORTED_HINT =
  'Use read_file for text/code files or file_read_image for images. Legacy Word .doc is not supported: save as .docx and use the Documents add-on.';

export interface ExtractFileTextOutput {
  fileName: string;
  format: string;
  content: string;
  truncated: boolean;
}

function extensionOf(fileName: string): string | undefined {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) {
    return undefined;
  }
  return fileName.slice(dot).toLowerCase();
}

export function detectDocumentFormat(mimeType: string, fileName: string): string | undefined {
  const byMime = FORMAT_BY_MIME[mimeType];
  if (byMime) {
    return byMime;
  }
  const ext = extensionOf(fileName);
  return ext === undefined ? undefined : FORMAT_BY_EXTENSION[ext];
}

function isDocumentsAddonFormat(mimeType: string, fileName: string): boolean {
  if (DOCUMENTS_ADDON_MIMES.has(mimeType)) {
    return true;
  }
  const ext = extensionOf(fileName);
  return ext !== undefined && DOCUMENTS_ADDON_EXTENSIONS.has(ext);
}

const extractPath = (input: unknown): string | undefined => (input as { path?: string }).path;

export function extractFileTextTool(options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('extract_file_text', {
    group: 'files',
    description: `Extract text from PDF (text layer) and CSV files. Returns plain text or Markdown. Word (.docx) and Excel (.xlsx, .xls) files are handled by the optional Documents add-on (documents_word / documents_excel). Fails with a clear error for scanned PDFs without a text layer and for unsupported formats. Use read_file for text/code files and file_read_image for images. ${CWD_PATH_HINT}`,
    operations: ['fs.read'],
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        path: { type: 'string' },
      },
      required: ['path'],
    },
    gate: fileAccessGate('read', extractPath),
    pathTargets: [extractPath],
    async execute(input, ctx) {
      const parsed = input as { path: string };
      const absolute = await resolveFileTargetAsync(ctx, parsed.path, 'read', options);
      const blocking = firstBlockingPattern(absolute, blocklist);
      if (blocking) {
        throw new Error(`Path is blocked (${blocking}): ${parsed.path}`);
      }
      const file = Bun.file(absolute);
      if (!(await file.exists())) {
        throw new Error(`File not found: ${parsed.path}`);
      }
      if (isDocumentsAddonFormat(file.type, parsed.path)) {
        throw new Error(
          `"${parsed.path}" is not supported by extract_file_text. ${DOCUMENTS_ADDON_HINT}`,
        );
      }
      const format = detectDocumentFormat(file.type, parsed.path);
      if (!format) {
        throw new Error(
          `"${parsed.path}" (${file.type || 'unknown type'}) is not a supported document format. Supported: ${SUPPORTED_FORMATS}. ${UNSUPPORTED_HINT}`,
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const content = await extractText(format, buffer);
      const truncated = content.length > MAX_TEXT_CHARS;
      const output: ExtractFileTextOutput = {
        fileName: parsed.path,
        format,
        content: truncated ? content.slice(0, MAX_TEXT_CHARS) : content,
        truncated,
      };
      return output;
    },
  });
}

async function extractText(format: string, buffer: Buffer): Promise<string> {
  switch (format) {
    case 'pdf':
      return extractPdf(buffer);
    case 'csv':
      return extractCsv(buffer);
    default:
      throw new Error(`Unsupported format: ${format}`);
  }
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const { preparePdfRuntime } = await import('./pdf-runtime.ts');
  await preparePdfRuntime();
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(buffer), verbosity: 0 });
  try {
    const result = await parser.getText();
    const meaningful = result.text.replace(/--\s*\d+\s*of\s*\d+\s*--/g, '').trim();
    if (meaningful === '') {
      throw new Error(
        'PDF has no text layer (likely a scan or image-only pages). OCR is required; no text could be extracted.',
      );
    }
    return result.text;
  } finally {
    await parser.destroy();
  }
}

async function toMarkdownTable(rows: Record<string, unknown>[]): Promise<string> {
  if (rows.length === 0) {
    return '(empty sheet)';
  }
  const headers = Object.keys(rows[0] ?? {});
  if (headers.length === 0) {
    return '(empty sheet)';
  }
  const escapeCell = (value: unknown) =>
    String(value).trim().replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [
    `| ${headers.map(escapeCell).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
  ];
  for (let index = 0; index < rows.length; index += 1) {
    if (index > 0 && index % 256 === 0) {
      await yieldToEventLoop();
    }
    const row = rows[index] ?? {};
    lines.push(`| ${headers.map((h) => escapeCell(row[h])).join(' | ')} |`);
  }
  return lines.join('\n');
}

function decodeCsvText(buffer: Buffer): string {
  try {
    if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
      return buffer.subarray(3).toString('utf8');
    }
    if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
      return buffer.subarray(2).toString('utf16le');
    }
    if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
      const body = Buffer.from(buffer.subarray(2));
      body.swap16();
      return body.toString('utf16le');
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('latin1').decode(buffer);
  }
}

async function extractCsv(buffer: Buffer): Promise<string> {
  const text = decodeCsvText(buffer);
  return await toMarkdownTable(await largeCsvRows(text));
}
