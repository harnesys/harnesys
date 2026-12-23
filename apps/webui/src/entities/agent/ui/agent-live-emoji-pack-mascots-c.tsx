import type { PackLayer, PackProps } from './agent-live-emoji-pack-parts';

export function capsuleLayers({ prefix }: PackProps): PackLayer[] {
  const ref = (id: string) => `url(#${prefix}-${id})`;
  return [
    {
      id: 'back',
      content: (
        <>
          <g filter={ref('shadow')}>
            <rect
              x="12"
              y="111"
              width="42"
              height="70"
              rx="20"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect
              x="18"
              y="118"
              width="27"
              height="56"
              rx="13"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="3"
            />
            <rect
              x="186"
              y="111"
              width="42"
              height="70"
              rx="20"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect
              x="195"
              y="118"
              width="27"
              height="56"
              rx="13"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="3"
            />
          </g>
        </>
      ),
    },
    {
      id: 'mid',
      content: (
        <>
          <g filter={ref('shadow')}>
            <path
              d="M120 34 Q202 34 208 103 L208 147 Q201 207 120 210 Q39 207 32 147 L32 103 Q38 34 120 34Z"
              fill={ref('white')}
              stroke="#fff"
              strokeWidth="3"
            />
            <path
              d="M71 56 Q120 36 169 56"
              fill="none"
              stroke="#fff"
              strokeOpacity=".65"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M43 163 Q55 201 93 204"
              fill="none"
              stroke="var(--pack-light)"
              strokeWidth="12"
              opacity=".8"
            />
          </g>
          <g>
            <rect
              x="48"
              y="78"
              width="144"
              height="111"
              rx="36"
              fill={ref('dark')}
              stroke="var(--pack-visor-stroke)"
              strokeWidth="4"
            />
            <path
              d="M109 171 Q120 179 131 171"
              fill="none"
              stroke="#54f5ff"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
          </g>
        </>
      ),
    },
    {
      id: 'antenna',
      content: (
        <>
          <g>
            <path d="M120 35 L120 20" stroke="#063246" strokeWidth="8" strokeLinecap="round" />
            <circle
              cx="120"
              cy="14"
              r="11"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="2"
            />
          </g>
        </>
      ),
    },
    {
      id: 'eyes',
      content: (
        <>
          <g>
            <rect
              x="102"
              y="101"
              width="36"
              height="60"
              rx="18"
              fill="#079cc5"
              opacity=".5"
              filter={ref('soft')}
            />
            <rect
              x="105"
              y="103"
              width="30"
              height="56"
              rx="15"
              fill="#54f5ff"
              filter={ref('glow')}
            />
            <ellipse cx="120" cy="131" rx="7" ry="15" fill="#03131f" />
            <ellipse cx="126.5" cy="120" rx="3.5" ry="5" fill="#fff" />
          </g>
        </>
      ),
    },
  ];
}

export function sleepyLayers({ prefix }: PackProps): PackLayer[] {
  const ref = (id: string) => `url(#${prefix}-${id})`;
  return [
    {
      id: 'back',
      content: (
        <>
          <g filter={ref('shadow')}>
            <rect
              x="12"
              y="117"
              width="42"
              height="66"
              rx="20"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect x="18" y="124" width="27" height="52" rx="13" fill={ref('body')} />
            <rect
              x="186"
              y="117"
              width="42"
              height="66"
              rx="20"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect x="195" y="124" width="27" height="52" rx="13" fill={ref('body')} />
          </g>
        </>
      ),
    },
    {
      id: 'mid',
      content: (
        <>
          <g filter={ref('shadow')}>
            <path
              d="M120 27 Q137 50 176 69 Q216 91 207 151 Q197 208 120 211 Q43 208 33 151 Q24 91 64 69 Q103 50 120 27Z"
              fill={ref('white')}
              stroke="#fff"
              strokeWidth="3"
            />
            <path
              d="M120 30 Q140 52 171 66 Q137 78 95 91 Q70 98 61 88 Q88 59 120 30Z"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="2"
            />
            <path
              d="M56 172 Q120 213 184 172"
              fill="none"
              stroke="var(--pack-shadow-line-2)"
              strokeOpacity=".45"
              strokeWidth="6"
            />
          </g>
          <g>
            <rect
              x="48"
              y="83"
              width="144"
              height="104"
              rx="43"
              fill={ref('dark')}
              stroke="var(--pack-visor-stroke)"
              strokeWidth="4"
            />
            <path
              d="M65 95 Q120 78 175 95"
              fill="none"
              stroke="#fff"
              strokeOpacity=".1"
              strokeWidth="3"
            />
          </g>
        </>
      ),
    },
    {
      id: 'face',
      content: (
        <>
          <g>
            <ellipse cx="120" cy="168" rx="4.5" ry="5.5" fill="#54f5ff" />
          </g>
        </>
      ),
    },
    {
      id: 'eyes',
      content: (
        <>
          <g>
            <path
              d="M84 135 Q120 160 156 135"
              fill="none"
              stroke="#0a789e"
              strokeWidth="14"
              strokeLinecap="round"
              filter={ref('soft')}
              opacity=".8"
            />
            <path
              d="M84 135 Q120 160 156 135"
              fill="none"
              stroke="#54f5ff"
              strokeWidth="9"
              strokeLinecap="round"
              filter={ref('glow')}
            />
          </g>
        </>
      ),
    },
    {
      id: 'eyes-open',
      animatedOnly: true,
      content: (
        <>
          <g>
            <ellipse
              cx="120"
              cy="133"
              rx="26.2"
              ry="26.2"
              fill="#0a789e"
              opacity=".5"
              filter={ref('soft')}
            />
            <circle cx="120" cy="133" r="23" fill="#54f5ff" filter={ref('glow')} />
            <circle cx="120" cy="133" r="12" fill="#03131f" />
            <circle cx="120" cy="133" r="6.7" fill="#061a2c" />
            <ellipse cx="127.6" cy="125.4" rx="4.6" ry="5.8" fill="#fff" />
          </g>
        </>
      ),
    },
  ];
}
