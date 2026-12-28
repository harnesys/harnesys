import { type AddonContext, AddonError, isAddonError } from '@harnesys/sdk';

const READ_CHUNK_BYTES = 4 * 1024 * 1024;
const WRITE_CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

export async function readBinaryFile(ctx: AddonContext, path: string): Promise<Buffer> {
  const stat = await ctx.files.stat(path);
  if (stat.size > MAX_DOCUMENT_BYTES) {
    throw new AddonError('invalid_params', {
      detail: `File "${path}" is ${Math.round(stat.size / (1024 * 1024))} MiB, above the ${Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024))} MiB limit`,
    });
  }
  const parts: Buffer[] = [];
  let offset = 0;
  let eof = false;
  while (!eof) {
    const chunk = await ctx.files.read({
      path,
      offset,
      length: READ_CHUNK_BYTES,
      encoding: 'base64',
    });
    const decoded = Buffer.from(chunk.data, 'base64');
    parts.push(decoded);
    offset += decoded.length;
    eof = chunk.eof || decoded.length === 0;
    if (offset > MAX_DOCUMENT_BYTES) {
      throw new AddonError('invalid_params', {
        detail: `File "${path}" exceeds the ${Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024))} MiB limit`,
      });
    }
  }
  return Buffer.concat(parts);
}

export async function writeBinaryFile(
  ctx: AddonContext,
  path: string,
  buffer: Buffer,
): Promise<{ path: string; size: number }> {
  if (buffer.length === 0) {
    return await ctx.files.write({
      path,
      data: '',
      encoding: 'base64',
    });
  }
  let written: { path: string; size: number } = { path, size: 0 };
  for (let offset = 0; offset < buffer.length; offset += WRITE_CHUNK_BYTES) {
    const slice = buffer.subarray(offset, offset + WRITE_CHUNK_BYTES);
    written = await ctx.files.write({
      path,
      data: slice.toString('base64'),
      encoding: 'base64',
      append: offset > 0,
    });
  }
  return written;
}

export async function fileExists(ctx: AddonContext, path: string): Promise<boolean> {
  try {
    await ctx.files.stat(path);
    return true;
  } catch (err) {
    if (isAddonError(err) && err.reason === 'not_found') {
      return false;
    }
    throw err;
  }
}
