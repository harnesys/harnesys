import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const addonRoot = join(import.meta.dir, '..');
const distDir = join(addonRoot, 'dist');
mkdirSync(distDir, { recursive: true });

// Step 1: Bundle browser-side viewer script (mammoth + xlsx + strict HTML sanitizer) as a self-contained IIFE.
const viewerBuild = await Bun.build({
  entrypoints: [join(addonRoot, 'src', 'viewer', 'viewer-app.ts')],
  target: 'browser',
  format: 'iife',
  minify: true,
});

if (!viewerBuild.success) {
  for (const log of viewerBuild.logs) {
    console.error(log);
  }
  process.exit(1);
}

const viewerOutput = viewerBuild.outputs[0];
if (viewerOutput === undefined) {
  console.error('harnesys.documents: viewer build produced no output');
  process.exit(1);
}
const viewerBundleJs = await viewerOutput.text();

// Step 2: Bundle add-on runtime for Bun with the browser viewer script embedded inline.
const runtimeBuild = await Bun.build({
  entrypoints: [join(addonRoot, 'src', 'index.ts')],
  target: 'bun',
  outdir: distDir,
  define: {
    __DOCUMENTS_VIEWER_BUNDLE__: JSON.stringify(viewerBundleJs),
  },
});

if (!runtimeBuild.success) {
  for (const log of runtimeBuild.logs) {
    console.error(log);
  }
  process.exit(1);
}
