import hljs from 'highlight.js/lib/common';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { memo, useState } from 'react';
import type { Components } from 'react-markdown';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { PluggableList } from 'unified';
import 'katex/dist/katex.min.css';
import { lastBlockOffset } from '@/shared/lib/markdown-blocks';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { MarkdownMermaid } from '@/shared/ui/markdown-mermaid';

interface MarkdownProps {
  text: string;
  className?: string;
  streaming?: boolean;
  components?: Components;
}
const STREAM_REMARK: PluggableList = [remarkGfm];
const FULL_REMARK: PluggableList = [remarkGfm, remarkMath];
const STREAM_REHYPE: PluggableList = [];
const FULL_REHYPE: PluggableList = [rehypeKatex];
const APP_LINK_SCHEMES = ['entity:', 'mention:', 'thread-attachment:'];
const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[a-z0-9+/=]+$/i;

function markdownUrlTransform(url: string): string {
  if (SAFE_IMAGE_DATA_URL.test(url)) {
    return url;
  }
  return APP_LINK_SCHEMES.some((scheme) => url.startsWith(scheme)) ? url : defaultUrlTransform(url);
}

const MarkdownBlock = memo(function MarkdownBlock({
  text,
  remarkPlugins,
  rehypePlugins,
  components,
}: {
  text: string;
  remarkPlugins: PluggableList;
  rehypePlugins: PluggableList;
  components: Components;
}) {
  if (text === '') {
    return null;
  }
  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={components}
      urlTransform={markdownUrlTransform}
    >
      {text}
    </ReactMarkdown>
  );
});

export const Markdown = memo(function Markdown({
  text,
  className,
  streaming = false,
  components: extraComponents,
}: MarkdownProps) {
  const full = extraComponents ? { ...components, ...extraComponents } : components;
  const stream = extraComponents ? { ...STREAM_COMPONENTS, ...extraComponents } : STREAM_COMPONENTS;
  const boundary = streaming ? lastBlockOffset(text) : text.length;
  return (
    <div
      className={cn('markdown px-1.5 text-foreground leading-[1.45]', className)}
      data-streaming={streaming ? 'true' : undefined}
    >
      <MarkdownBlock
        text={text.slice(0, boundary)}
        remarkPlugins={FULL_REMARK}
        rehypePlugins={FULL_REHYPE}
        components={full}
      />
      <MarkdownBlock
        text={text.slice(boundary)}
        remarkPlugins={streaming ? STREAM_REMARK : FULL_REMARK}
        rehypePlugins={streaming ? STREAM_REHYPE : FULL_REHYPE}
        components={streaming ? stream : full}
      />
    </div>
  );
});
const components: Components = {
  code({ className, children }) {
    const text = String(children).replace(/\n$/, '');
    const lang = /language-([a-z0-9_+-]+)/i.exec(className ?? '')?.[1];
    if (lang === 'mermaid') {
      return <MarkdownMermaid chart={text} />;
    }
    if (lang === undefined && !text.includes('\n')) {
      return (
        <code className="rounded-sm bg-muted px-1 py-px text-[12px] text-foreground">{text}</code>
      );
    }
    return <MarkdownCodeBlock text={text} html={highlightCode(text, lang)} />;
  },
  pre({ children }) {
    return <>{children}</>;
  },
  table({ children, ...props }) {
    return (
      <div className="markdown-table-wrap">
        <table {...props}>{children}</table>
      </div>
    );
  },
};
function streamCode({ className, children }: { className?: string; children?: React.ReactNode }) {
  const text = String(children).replace(/\n$/, '');
  if (!className && !text.includes('\n')) {
    return (
      <code className="rounded-sm bg-muted px-1 py-px text-[12px] text-foreground">{text}</code>
    );
  }
  return <MarkdownCodeBlock text={text} html={escapeHtml(text)} />;
}
function MarkdownCodeBlock({ text, html }: { text: string; html: string }) {
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };
  return (
    <div className="markdown-code group">
      <Button
        variant="ghost"
        size="icon-xs"
        className="absolute top-1.5 right-1.5 z-10 h-6 w-6 text-muted-foreground transition-colors hover:text-foreground"
        onClick={onCopy}
        title={copied ? 'Copied' : 'Copy'}
        aria-label="Copy code"
      >
        {copied ? <CheckIcon className="size-3 text-status-ok" /> : <CopyIcon className="size-3" />}
      </Button>
      <pre className="overflow-x-auto rounded-md border border-border bg-muted/50 px-2.5 py-2">
        <code
          className="hljs font-mono text-[12px] leading-[1.45]"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </pre>
    </div>
  );
}
const STREAM_COMPONENTS: Components = { code: streamCode, pre: components.pre };
const HIGHLIGHT_CACHE_MAX = 200;
const AUTO_HIGHLIGHT_MAX_CHARS = 4_000;
const highlightCache = new Map<string, string>();

export function highlightCode(text: string, lang: string | undefined): string {
  const key = `${lang ?? ''}\0${text}`;
  const cached = highlightCache.get(key);
  if (cached !== undefined) {
    highlightCache.delete(key);
    highlightCache.set(key, cached);
    return cached;
  }
  let html: string;
  if (lang !== undefined && hljs.getLanguage(lang) !== undefined) {
    html = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
  } else if (text.length > AUTO_HIGHLIGHT_MAX_CHARS) {
    html = escapeHtml(text);
  } else {
    const detected = hljs.highlightAuto(text);
    html =
      detected.language !== undefined && detected.value.length > 0
        ? detected.value
        : escapeHtml(text);
  }
  if (highlightCache.size >= HIGHLIGHT_CACHE_MAX) {
    const oldest = highlightCache.keys().next().value;
    if (oldest !== undefined) {
      highlightCache.delete(oldest);
    }
  }
  highlightCache.set(key, html);
  return html;
}
function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
