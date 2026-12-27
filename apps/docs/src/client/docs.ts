interface MermaidApi {
  initialize: (config: ReturnType<typeof mermaidConfig>) => void;
  render: (id: string, source: string) => Promise<{ svg: string }>;
}

let mermaidPromise: Promise<MermaidApi> | null = null;

function getMermaid(): Promise<MermaidApi> {
  mermaidPromise ??= import('mermaid').then((mod) => mod.default);
  return mermaidPromise;
}

function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function mermaidConfig() {
  const background = token('--background', '#0f1114');
  const foreground = token('--foreground', '#ecedef');
  const muted = token('--muted', '#1c2025');
  const mutedFg = token('--muted-foreground', '#8a9098');
  const card = token('--card', '#16191d');
  const border = token('--border', '#25282d');
  const live = token('--live', '#d4783a');
  const primaryFg = token('--primary-foreground', '#14161a');
  return {
    startOnLoad: false,
    securityLevel: 'strict' as const,
    theme: 'base' as const,
    fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
    themeVariables: {
      darkMode: document.documentElement.classList.contains('dark'),
      background,
      primaryColor: card,
      primaryTextColor: foreground,
      primaryBorderColor: border,
      lineColor: mutedFg,
      secondaryColor: muted,
      tertiaryColor: card,
      mainBkg: card,
      nodeBorder: border,
      clusterBkg: muted,
      clusterBorder: border,
      titleColor: foreground,
      edgeLabelBackground: card,
      textColor: foreground,
      labelTextColor: foreground,
      actorBkg: card,
      actorBorder: border,
      actorTextColor: foreground,
      signalColor: mutedFg,
      signalTextColor: foreground,
      noteBkgColor: muted,
      noteBorderColor: border,
      noteTextColor: foreground,
      activationBkgColor: muted,
      activationBorderColor: live,
      attributeBackgroundColorOdd: card,
      attributeBackgroundColorEven: muted,
      fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
      fontSize: '13px',
      pie1: live,
      pie2: mutedFg,
      pie3: border,
      pieTitleTextColor: foreground,
      pieSectionTextColor: foreground,
      pieLegendTextColor: foreground,
      pieStrokeColor: background,
      git0: live,
      git1: mutedFg,
      gitBranchLabel0: primaryFg,
    },
    flowchart: {
      htmlLabels: true,
      curve: 'basis' as const,
      padding: 8,
      nodeSpacing: 28,
      rankSpacing: 28,
      diagramPadding: 6,
      wrappingWidth: 160,
    },
  };
}

let renderChain: Promise<void> = Promise.resolve();

async function renderMermaidCharts(): Promise<void> {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('.markdown-mermaid'));
  if (nodes.length === 0) {
    return;
  }
  const mermaid = await getMermaid();
  mermaid.initialize(mermaidConfig());
  for (const node of nodes) {
    const source = node.dataset.chart ?? '';
    if (!source.trim()) {
      continue;
    }
    const id = `mermaid-${Math.random().toString(36).slice(2, 10)}`;
    try {
      const { svg } = await mermaid.render(id, source);
      node.innerHTML = svg;
    } catch (error) {
      const pre = document.createElement('pre');
      pre.className = 'mermaid-error';
      pre.textContent = source;
      node.replaceChildren(pre);
      node.dataset.mermaidError = error instanceof Error ? error.message : 'render failed';
    }
  }
}

function queueMermaid(): void {
  renderChain = renderChain.then(renderMermaidCharts, renderMermaidCharts);
  void renderChain;
}

function setupCopyButtons(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-code]')) {
    button.addEventListener('click', async () => {
      const code = button.parentElement?.querySelector('pre code')?.textContent ?? '';
      try {
        await navigator.clipboard.writeText(code);
        button.dataset.copied = '';
        window.setTimeout(() => {
          delete button.dataset.copied;
        }, 1500);
      } catch {
        // Clipboard unavailable (insecure context or denied permission).
      }
    });
  }
}

function setupNav(): void {
  const toggle = document.getElementById('menu-toggle');
  const backdrop = document.getElementById('nav-backdrop');
  const close = () => document.body.classList.remove('nav-open');
  toggle?.addEventListener('click', () => document.body.classList.toggle('nav-open'));
  backdrop?.addEventListener('click', close);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      close();
    }
  });
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.sidebar a')) {
    link.addEventListener('click', close);
  }
}

function setupTheme(): void {
  const button = document.getElementById('theme-toggle');
  button?.addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.classList.toggle('dark');
    try {
      localStorage.setItem('harnesys-docs-theme', dark ? 'dark' : 'light');
    } catch {
      // Storage unavailable.
    }
    queueMermaid();
  });
}

function setupTocSpy(): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.toc-link'));
  if (links.length === 0) {
    return;
  }
  const map = new Map<string, HTMLAnchorElement>();
  for (const link of links) {
    const id = link.getAttribute('href')?.slice(1);
    if (id) {
      map.set(id, link);
    }
  }
  const headings = Array.from(map.keys())
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => el !== null);
  if (headings.length === 0) {
    return;
  }

  const update = () => {
    let current = headings[0];
    for (const heading of headings) {
      if (heading.getBoundingClientRect().top <= 110) {
        current = heading;
      } else {
        break;
      }
    }
    for (const link of links) {
      link.classList.remove('is-active');
    }
    if (current) {
      map.get(current.id)?.classList.add('is-active');
    }
  };
  window.addEventListener('scroll', update, { passive: true });
  update();
}

setupCopyButtons();
setupNav();
setupTheme();
setupTocSpy();
queueMermaid();
