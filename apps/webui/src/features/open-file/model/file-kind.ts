export type OpenFileKind = 'text' | 'image' | 'video' | 'audio' | 'pdf' | 'docx' | 'xlsx' | 'dxf';
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const SVG_EXTS = new Set(['svg']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac']);
const DXF_EXTS = new Set(['dxf']);
const PDF_EXTS = new Set(['pdf']);
const DOCX_EXTS = new Set(['docx']);
const XLSX_EXTS = new Set(['xlsx', 'xls']);
const CSV_EXTS = new Set(['csv', 'tsv']);
const MARKDOWN_EXTS = new Set(['md', 'mdx', 'markdown']);
const HTML_EXTS = new Set(['html', 'htm']);
export function fileBasename(path: string): string {
  return path.replaceAll('\\', '/').split('/').pop() ?? path;
}
export function fileExtension(path: string): string {
  const base = fileBasename(path);
  if (base.startsWith('.') && !base.slice(1).includes('.')) {
    return base.slice(1).toLowerCase();
  }
  const dot = base.lastIndexOf('.');
  if (dot <= 0) {
    return '';
  }
  return base.slice(dot + 1).toLowerCase();
}
/** Anything without a dedicated renderer opens as text; the reader rejects binary content. */
export function openFileKind(path: string): OpenFileKind {
  const ext = fileExtension(path);
  if (SVG_EXTS.has(ext) || CSV_EXTS.has(ext)) {
    return 'text';
  }
  if (IMAGE_EXTS.has(ext)) {
    return 'image';
  }
  if (VIDEO_EXTS.has(ext)) {
    return 'video';
  }
  if (AUDIO_EXTS.has(ext)) {
    return 'audio';
  }
  if (PDF_EXTS.has(ext)) {
    return 'pdf';
  }
  if (DOCX_EXTS.has(ext)) {
    return 'docx';
  }
  if (XLSX_EXTS.has(ext)) {
    return 'xlsx';
  }
  if (DXF_EXTS.has(ext)) {
    return 'dxf';
  }
  return 'text';
}
export function isMarkdownPath(path: string): boolean {
  return MARKDOWN_EXTS.has(fileExtension(path));
}
export function isSvgPath(path: string): boolean {
  return SVG_EXTS.has(fileExtension(path));
}
export function isCsvPath(path: string): boolean {
  return CSV_EXTS.has(fileExtension(path));
}
export function isHtmlPath(path: string): boolean {
  return HTML_EXTS.has(fileExtension(path));
}
