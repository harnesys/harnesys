export function dirnamePath(filePath: string): string {
  const i = filePath.lastIndexOf('/');
  if (i <= 0) {
    return '';
  }
  return filePath.slice(0, i);
}

export function basenamePath(filePath: string): string {
  const i = filePath.lastIndexOf('/');
  return i === -1 ? filePath : filePath.slice(i + 1);
}

export function resolveRelativePath(fromFile: string, spec: string): string {
  const base = dirnamePath(fromFile);
  const joined = base ? `${base}/${spec}` : spec;
  const parts = joined.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join('/');
}
