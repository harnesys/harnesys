import type { PackLayer, PackProps } from './agent-live-emoji-pack-parts';

export function cyclopsLayers({ prefix }: PackProps): PackLayer[] {
  const ref = (id: string) => `url(#${prefix}-${id})`;
  return [
    {
      id: 'back',
      content: (
        <>
          <g filter={ref('shadow')}>
            <rect
              x="14"
              y="101"
              width="38"
              height="76"
              rx="18"
              fill="#062c3c"
              stroke="#071725"
              strokeWidth="5"
            />
            <rect
              x="18"
              y="108"
              width="26"
              height="61"
              rx="13"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="3"
            />
            <rect
              x="188"
              y="101"
              width="38"
              height="76"
              rx="18"
              fill="#062c3c"
              stroke="#071725"
              strokeWidth="5"
            />
            <rect
              x="192"
              y="108"
              width="26"
              height="61"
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
            <circle cx="120" cy="124" r="91" fill="#031e2c" />
            <circle
              cx="120"
              cy="120"
              r="87"
              fill={ref('body')}
              stroke="var(--pack-edge)"
              strokeWidth="3"
            />
            <circle cx="120" cy="120" r="87" fill={ref('gloss')} />
            <path
              d="M47 75 Q78 30 126 34"
              fill="none"
              stroke="var(--pack-hi)"
              strokeOpacity=".65"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M54 174 Q120 220 183 169"
              fill="none"
              stroke="var(--pack-outline)"
              strokeOpacity=".55"
              strokeWidth="7"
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
            <path
              d="M120 34 Q119 20 134 14"
              stroke="#062b3c"
              strokeWidth="9"
              strokeLinecap="round"
              fill="none"
            />
            <circle
              cx="140"
              cy="12"
              r="12"
              fill={ref('body')}
              stroke="var(--pack-edge)"
              strokeWidth="2"
            />
            <ellipse cx="143" cy="8" rx="4" ry="3" fill="#fff" opacity=".8" />
          </g>
        </>
      ),
    },
    {
      id: 'eyes',
      content: (
        <>
          <g>
            <circle cx="120" cy="120" r="59" fill="#061a2c" stroke="#073c57" strokeWidth="7" />
            <circle cx="120" cy="120" r="53" fill={ref('white')} />
            <circle cx="120" cy="120" r="43" fill={ref('cyan')} filter={ref('glow')} />
            <circle cx="120" cy="120" r="31" fill="#03101e" />
            <circle cx="120" cy="120" r="23" fill={ref('dark')} />
            <ellipse cx="137" cy="100" rx="10" ry="12" fill="#fff" />
            <circle cx="103" cy="139" r="3" fill="#49f7ff" />
          </g>
        </>
      ),
    },
  ];
}

export function visorLayers({ prefix }: PackProps): PackLayer[] {
  const ref = (id: string) => `url(#${prefix}-${id})`;
  return [
    {
      id: 'back',
      content: (
        <>
          <g filter={ref('shadow')}>
            <rect
              x="13"
              y="100"
              width="39"
              height="72"
              rx="18"
              fill="#061d2d"
              stroke="#06101b"
              strokeWidth="5"
            />
            <rect
              x="18"
              y="107"
              width="27"
              height="58"
              rx="13"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="3"
            />
            <rect
              x="188"
              y="100"
              width="39"
              height="72"
              rx="18"
              fill="#061d2d"
              stroke="#06101b"
              strokeWidth="5"
            />
            <rect
              x="193"
              y="107"
              width="27"
              height="58"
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
              d="M32 116 Q32 42 120 37 Q208 42 208 116 L208 137 Q204 204 120 207 Q36 204 32 137Z"
              fill={ref('white')}
              stroke="var(--pack-shell-gloss)"
              strokeWidth="3"
            />
            <path
              d="M49 73 Q120 28 191 73"
              fill="none"
              stroke="#fff"
              strokeOpacity=".6"
              strokeWidth="8"
              strokeLinecap="round"
            />
            <path
              d="M81 43 Q120 24 159 43 Q145 61 120 61 Q95 61 81 43Z"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="2"
            />
            <path
              d="M54 173 Q120 216 186 173"
              fill="none"
              stroke="var(--pack-shadow-line)"
              strokeOpacity=".4"
              strokeWidth="5"
            />
          </g>
          <g>
            <rect
              x="47"
              y="78"
              width="146"
              height="106"
              rx="43"
              fill={ref('dark')}
              stroke="var(--pack-visor-stroke)"
              strokeWidth="4"
            />
            <path
              d="M105 161 Q120 171 135 161"
              fill="none"
              stroke="#54f5ff"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <path
              d="M66 91 Q120 72 172 91"
              fill="none"
              stroke="#fff"
              strokeOpacity=".12"
              strokeWidth="3"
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
            <ellipse
              cx="120"
              cy="126"
              rx="29.6"
              ry="29.6"
              fill="#0a789e"
              opacity=".5"
              filter={ref('soft')}
            />
            <circle cx="120" cy="126" r="26" fill="#54f5ff" filter={ref('glow')} />
            <circle cx="120" cy="126" r="13.5" fill="#03131f" />
            <circle cx="120" cy="126" r="7.5" fill="#061a2c" />
            <ellipse cx="128.6" cy="117.4" rx="5.2" ry="6.5" fill="#fff" />
          </g>
        </>
      ),
    },
  ];
}
