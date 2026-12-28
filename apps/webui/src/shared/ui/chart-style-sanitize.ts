import type { ChartConfig } from './chart';

const THEMES = { light: '', dark: '.dark' } as const;

const SAFE_KEY_PATTERN = /^[a-zA-Z0-9_-]+$/;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const CSS_VAR_COLOR_PATTERN = /^var\(\s*--[a-zA-Z0-9_-]+\s*\)$/;
const FUNCTIONAL_COLOR_PATTERN =
  /^(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb)\(\s*(?:[+-]?(?:\d+\.?\d*|\.\d+)(?:%|deg|rad|grad|turn)?|none)(?:[\s,/]+(?:[+-]?(?:\d+\.?\d*|\.\d+)(?:%|deg|rad|grad|turn)?|none)){2,3}\s*\)$/i;

const CSS_NAMED_COLORS = new Set<string>([
  'aliceblue',
  'antiquewhite',
  'aqua',
  'aquamarine',
  'azure',
  'beige',
  'bisque',
  'black',
  'blanchedalmond',
  'blue',
  'blueviolet',
  'brown',
  'burlywood',
  'cadetblue',
  'chartreuse',
  'chocolate',
  'coral',
  'cornflowerblue',
  'cornsilk',
  'crimson',
  'currentcolor',
  'cyan',
  'darkblue',
  'darkcyan',
  'darkgoldenrod',
  'darkgray',
  'darkgreen',
  'darkgrey',
  'darkkhaki',
  'darkmagenta',
  'darkolivegreen',
  'darkorange',
  'darkorchid',
  'darkred',
  'darksalmon',
  'darkseagreen',
  'darkslateblue',
  'darkslategray',
  'darkslategrey',
  'darkturquoise',
  'darkviolet',
  'deeppink',
  'deepskyblue',
  'dimgray',
  'dimgrey',
  'dodgerblue',
  'firebrick',
  'floralwhite',
  'forestgreen',
  'fuchsia',
  'gainsboro',
  'ghostwhite',
  'gold',
  'goldenrod',
  'gray',
  'green',
  'greenyellow',
  'grey',
  'honeydew',
  'hotpink',
  'indianred',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lavenderblush',
  'lawngreen',
  'lemonchiffon',
  'lightblue',
  'lightcoral',
  'lightcyan',
  'lightgoldenrodyellow',
  'lightgray',
  'lightgreen',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'lightseagreen',
  'lightskyblue',
  'lightslategray',
  'lightslategrey',
  'lightsteelblue',
  'lightyellow',
  'lime',
  'limegreen',
  'linen',
  'magenta',
  'maroon',
  'mediumaquamarine',
  'mediumblue',
  'mediumorchid',
  'mediumpurple',
  'mediumseagreen',
  'mediumslateblue',
  'mediumspringgreen',
  'mediumturquoise',
  'mediumvioletred',
  'midnightblue',
  'mintcream',
  'mistyrose',
  'moccasin',
  'navajowhite',
  'navy',
  'oldlace',
  'olive',
  'olivedrab',
  'orange',
  'orangered',
  'orchid',
  'palegoldenrod',
  'palegreen',
  'paleturquoise',
  'palevioletred',
  'papayawhip',
  'peachpuff',
  'peru',
  'pink',
  'plum',
  'powderblue',
  'purple',
  'rebeccapurple',
  'red',
  'rosybrown',
  'royalblue',
  'saddlebrown',
  'salmon',
  'sandybrown',
  'seagreen',
  'seashell',
  'sienna',
  'silver',
  'skyblue',
  'slateblue',
  'slategray',
  'slategrey',
  'snow',
  'springgreen',
  'steelblue',
  'tan',
  'teal',
  'thistle',
  'tomato',
  'transparent',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'whitesmoke',
  'yellow',
  'yellowgreen',
]);

export function sanitizeChartCssKey(key: string): string | null {
  return SAFE_KEY_PATTERN.test(key) ? key : null;
}

export function sanitizeChartCssId(id: string): string | null {
  return SAFE_KEY_PATTERN.test(id) ? id : null;
}

export function sanitizeChartCssColor(raw: string): string | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }
  if (/[;{}<>\\"'\r\n]/.test(value)) {
    return null;
  }
  const lower = value.toLowerCase();
  if (
    lower.includes('url(') ||
    lower.includes('expression(') ||
    lower.includes('@import') ||
    lower.includes('/*') ||
    lower.includes('*/')
  ) {
    return null;
  }
  if (HEX_COLOR_PATTERN.test(value)) {
    return value;
  }
  if (CSS_VAR_COLOR_PATTERN.test(value)) {
    return value;
  }
  if (FUNCTIONAL_COLOR_PATTERN.test(value)) {
    return value;
  }
  if (CSS_NAMED_COLORS.has(lower)) {
    return value;
  }
  return null;
}

export function buildChartStyleCss(id: string, config: ChartConfig): string | null {
  const safeId = sanitizeChartCssId(id);
  if (!safeId) {
    return null;
  }
  const entries = Object.entries(config).filter(([, item]) => item.theme ?? item.color);
  if (entries.length === 0) {
    return null;
  }
  const blocks: string[] = [];
  for (const [theme, prefix] of Object.entries(THEMES)) {
    const declarations: string[] = [];
    for (const [rawKey, itemConfig] of entries) {
      const safeKey = sanitizeChartCssKey(rawKey);
      if (!safeKey) {
        continue;
      }
      const rawColor =
        itemConfig.theme?.[theme as keyof typeof itemConfig.theme] ?? itemConfig.color;
      const safeColor = typeof rawColor === 'string' ? sanitizeChartCssColor(rawColor) : null;
      if (!safeColor) {
        continue;
      }
      declarations.push(`  --color-${safeKey}: ${safeColor};`);
    }
    if (declarations.length > 0) {
      const selector = prefix ? `${prefix} [data-chart=${safeId}]` : `[data-chart=${safeId}]`;
      blocks.push(`${selector} {\n${declarations.join('\n')}\n}`);
    }
  }
  return blocks.length > 0 ? blocks.join('\n') : null;
}
