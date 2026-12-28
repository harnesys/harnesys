import { useEffect, useId, useRef, useState } from 'react';
import { studioMermaidConfig } from '@/shared/ui/mermaid-theme';
import { useTheme } from '@/shared/ui/theme-provider';

interface MermaidApi {
  initialize: (config: ReturnType<typeof studioMermaidConfig>) => void;
  render: (
    id: string,
    text: string,
  ) => Promise<{
    svg: string;
  }>;
}
let mermaidModule: MermaidApi | null = null;
let mermaidLoading: Promise<MermaidApi> | null = null;
let initKey: string | null = null;
let renderChain: Promise<void> = Promise.resolve();
function getMermaid(): Promise<MermaidApi> {
  if (mermaidModule) {
    return Promise.resolve(mermaidModule);
  }
  if (!mermaidLoading) {
    mermaidLoading = import('mermaid').then((mod) => {
      mermaidModule = mod.default;
      return mermaidModule;
    });
  }
  return mermaidLoading;
}
function ensureInit(dark: boolean): Promise<MermaidApi> {
  const key = `${dark ? 'dark' : 'light'}:v7`;
  return getMermaid().then((mermaid) => {
    if (initKey !== key) {
      mermaid.initialize(studioMermaidConfig(dark));
      initKey = key;
    }
    return mermaid;
  });
}
function queueRender<T>(task: () => Promise<T>): Promise<T> {
  const run = renderChain.then(task, task);
  renderChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
export function sanitizeMermaidSource(source: string): string {
  return source
    .replace(/^---[\s\S]*?\n---\s*\n?/m, '')
    .replace(/^\s*%%\{[\s\S]*?\}%%\s*\n?/gm, '')
    .replace(/^\s*style\s+\S+.*$/gm, '')
    .replace(/^\s*classDef\s+\S+.*$/gm, '')
    .replace(/^\s*linkStyle\s+\S+.*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}
function mindmapBranchTints(): string[] {
  return [
    cssVar('--chart-1', '#d4783a'),
    cssVar('--chart-2', '#8a9098'),
    cssVar('--chart-4', '#667078'),
    cssVar('--chart-5', '#c4622d'),
    cssVar('--live', '#d4783a'),
    cssVar('--muted-foreground', '#8a9098'),
  ];
}
function mindmapSectionIndex(node: Element): number | null {
  if (node.classList.contains('section-root') || node.classList.contains('section--1')) {
    return null;
  }
  for (const name of Array.from(node.classList)) {
    const match = /^section-(\d+)$/.exec(name);
    if (match) {
      return Number(match[1]);
    }
  }
  return 0;
}
function mix(tint: string, base: string, amount: number): string {
  return `color-mix(in oklab, ${tint} ${amount}%, ${base})`;
}
interface MindmapPalette {
  muted: string;
  card: string;
  border: string;
  foreground: string;
  mutedFg: string;
  live: string;
  tints: string[];
}
function mindmapPalette(): MindmapPalette {
  return {
    muted: cssVar('--muted', '#eceeef'),
    card: cssVar('--card', '#fbfbfc'),
    border: cssVar('--border', '#e2e4e7'),
    foreground: cssVar('--foreground', '#16181d'),
    mutedFg: cssVar('--muted-foreground', '#667078'),
    live: cssVar('--live', '#d4783a'),
    tints: mindmapBranchTints(),
  };
}
function paintSvgProps(el: Element, fill: string, stroke: string): void {
  if (!(el instanceof SVGElement)) {
    return;
  }
  el.style.setProperty('fill', fill, 'important');
  el.style.setProperty('stroke', stroke, 'important');
}
function paintMindmapNode(node: Element, palette: MindmapPalette): void {
  const section = mindmapSectionIndex(node);
  const tint =
    section === null
      ? palette.live
      : (palette.tints[section % palette.tints.length] ?? palette.live);
  const fill =
    section === null ? mix(palette.live, palette.muted, 48) : mix(tint, palette.card, 30);
  const stroke = section === null ? palette.live : mix(tint, palette.border, 50);
  for (const shape of Array.from(
    node.querySelectorAll(':is(rect, circle, path, polygon, ellipse, .node-bkg)'),
  )) {
    if (shape.classList.contains('node-line-') || shape.tagName.toLowerCase() === 'line') {
      continue;
    }
    paintSvgProps(shape, fill, stroke);
  }
  for (const text of Array.from(node.querySelectorAll('text, tspan'))) {
    if (text instanceof SVGElement) {
      text.style.setProperty('fill', palette.foreground, 'important');
    }
  }
  for (const line of Array.from(node.querySelectorAll('line, .node-line-'))) {
    if (line instanceof SVGElement) {
      line.style.setProperty('stroke', stroke, 'important');
    }
  }
}
function edgeTint(edge: Element, palette: MindmapPalette): string {
  for (const name of Array.from(edge.classList)) {
    const match = /^section-edge-(\d+)$/.exec(name);
    if (match) {
      return palette.tints[Number(match[1]) % palette.tints.length] ?? palette.mutedFg;
    }
  }
  return palette.mutedFg;
}
function paintMindmapEdge(edge: Element, palette: MindmapPalette): void {
  if (!(edge instanceof SVGElement)) {
    return;
  }
  const tint = edgeTint(edge, palette);
  edge.style.setProperty('stroke', mix(tint, palette.mutedFg, 55), 'important');
  edge.style.setProperty('fill', 'none', 'important');
}
function paintMindmap(host: HTMLElement): void {
  if (!host.querySelector('.mindmap-node, .node-bkg')) {
    return;
  }
  const palette = mindmapPalette();
  for (const node of Array.from(host.querySelectorAll('.mindmap-node'))) {
    paintMindmapNode(node, palette);
  }
  for (const edge of Array.from(host.querySelectorAll('[class*="section-edge-"]'))) {
    paintMindmapEdge(edge, palette);
  }
}
function normalizeSvgSize(host: HTMLElement): void {
  const svg = host.querySelector('svg');
  if (!(svg instanceof SVGSVGElement)) {
    return;
  }
  const box = svg.getBoundingClientRect();
  const viewBox = svg.viewBox.baseVal;
  const width = Math.ceil(viewBox.width > 0 ? viewBox.width : box.width);
  const height = Math.ceil(viewBox.height > 0 ? viewBox.height : box.height);
  if (width <= 0 || height <= 0) {
    return;
  }
  svg.style.width = `${width}px`;
  svg.style.height = `${height}px`;
  svg.style.maxWidth = 'none';
}
export function useMermaidRender(source: string, naturalSize = false) {
  const hostRef = useRef<HTMLDivElement>(null);
  const reactId = useId().replaceAll(':', '');
  const { theme } = useTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    if (!source) {
      setFailed(true);
      return;
    }
    void queueRender(async () => {
      const host = hostRef.current;
      if (!host || cancelled) {
        return;
      }
      host.replaceChildren();
      const id = `mmd-${reactId}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        const dark =
          theme === 'dark' ||
          (theme === 'system' && document.documentElement.classList.contains('dark'));
        const mermaid = await ensureInit(dark);
        if (cancelled) {
          return;
        }
        const { svg } = await mermaid.render(id, source);
        document.getElementById(`d${id}`)?.remove();
        document.getElementById(id)?.remove();
        if (cancelled) {
          return;
        }
        host.innerHTML = svg;
        if (naturalSize) {
          normalizeSvgSize(host);
        }
        paintMindmap(host);
      } catch {
        document.getElementById(`d${id}`)?.remove();
        document.getElementById(id)?.remove();
        if (!cancelled) {
          setFailed(true);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [source, reactId, theme, naturalSize]);
  return { hostRef, failed };
}
export function useCopyText(text: string) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1500);
    } catch {}
  };
  return { copied, copy: () => void copy() };
}
