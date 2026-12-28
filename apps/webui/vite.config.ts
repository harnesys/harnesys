import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { DEFAULT_API_PORT, DEFAULT_DEV_SERVER_PORT } from './src/shared/config/constants.ts';

const root = import.meta.dirname;
const serverEnvDir = path.resolve(root, '..', 'server');
const BENIGN_PROXY_CODES = new Set(['EPIPE', 'ECONNRESET', 'ECONNABORTED']);

function quietWsProxyDisconnects(): Plugin {
  return {
    name: 'quiet-ws-proxy-disconnects',
    configureServer(server) {
      const logger = server.config.logger;
      const original = logger.error.bind(logger);
      logger.error = (msg, options) => {
        const text = typeof msg === 'string' ? msg : String(msg);
        const code =
          options?.error &&
          typeof options.error === 'object' &&
          'code' in options.error &&
          typeof (
            options.error as {
              code?: unknown;
            }
          ).code === 'string'
            ? (
                options.error as {
                  code: string;
                }
              ).code
            : '';
        if (
          BENIGN_PROXY_CODES.has(code) &&
          (text.includes('ws proxy error') || text.includes('ws proxy socket error'))
        ) {
          return;
        }
        original(msg, options);
      };
    },
  };
}

function markdownAsText(): Plugin {
  return {
    name: 'markdown-as-text',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0] ?? id;
      if (!file.endsWith('.md')) {
        return null;
      }
      return { code: `export default ${JSON.stringify(code)};`, map: null };
    },
  };
}

function stampServiceWorker(): Plugin {
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    writeBundle(options) {
      const outDir = options.dir ?? path.resolve(root, 'dist');
      const workerPath = path.join(outDir, 'sw.js');
      if (!existsSync(workerPath)) {
        return;
      }
      const indexPath = path.join(outDir, 'index.html');
      const html = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
      const assets = [...new Set(html.match(/\/assets\/[A-Za-z0-9._-]+/g) ?? [])];
      const stamp = Date.now().toString(36);
      const source = readFileSync(workerPath, 'utf8')
        .replaceAll('__BUILD_ID__', () => stamp)
        .replace(
          'const PRECACHE_ASSETS = [];',
          () => `const PRECACHE_ASSETS = ${JSON.stringify(assets)};`,
        );
      writeFileSync(workerPath, source);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, serverEnvDir, '');
  const apiPort = readPort(env.PORT ?? env.SERVER_PORT, DEFAULT_API_PORT);
  const uiPort = readPort(env.VITE_DEV_SERVER_PORT, DEFAULT_DEV_SERVER_PORT);
  return {
    root,
    envDir: serverEnvDir,
    envPrefix: ['VITE_', 'CLIENT_'],
    plugins: [
      react(),
      babel({ presets: [reactCompilerPreset()] }),
      tailwindcss(),
      markdownAsText(),
      quietWsProxyDisconnects(),
      stampServiceWorker(),
    ],
    optimizeDeps: {
      include: ['@tauri-apps/api/event'],
    },
    resolve: {
      alias: {
        '@': path.resolve(root, './src'),
        '@harnesys/studio-shared': path.resolve(root, '../../packages/studio-shared/types.ts'),
        'harnesys/domain': path.resolve(root, '../../packages/harnesys/domain.ts'),
        'harnesys/models': path.resolve(root, '../../packages/harnesys/models.ts'),
        'harnesys/validate': path.resolve(
          root,
          '../../packages/harnesys/src/application/validate.ts',
        ),
        harnesys: path.resolve(root, '../../packages/harnesys/index.ts'),
      },
    },
    server: {
      port: uiPort,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${apiPort}`,
          changeOrigin: false,
          timeout: 0,
          proxyTimeout: 0,
          ws: true,
          configure(proxy) {
            proxy.on('proxyRes', (proxyRes, _req, res) => {
              const type = header(proxyRes.headers['content-type']);
              if (!type.includes('text/event-stream')) {
                return;
              }
              res.setHeader('Content-Type', 'text/event-stream');
              res.setHeader('Cache-Control', 'no-cache, no-transform');
              res.setHeader('X-Accel-Buffering', 'no');
              res.flushHeaders?.();
            });
          },
        },
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /[\\/]node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-query',
                test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-base-ui',
                test: /[\\/]node_modules[\\/](@base-ui|@floating-ui)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-tiptap',
                test: /[\\/]node_modules[\\/](@tiptap|prosemirror-|lowlight)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-monaco',
                test: /[\\/]node_modules[\\/](monaco-editor|@monaco-editor)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-xyflow',
                test: /[\\/]node_modules[\\/](@xyflow|dagre)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-recharts',
                test: /[\\/]node_modules[\\/](recharts|d3-|victory-vendor)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-xterm',
                test: /[\\/]node_modules[\\/]@xterm[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
  };
});

function readPort(raw: string | undefined, fallback: number): number {
  const value = Number(raw ?? fallback);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function header(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? '';
  }
  return value ?? '';
}
