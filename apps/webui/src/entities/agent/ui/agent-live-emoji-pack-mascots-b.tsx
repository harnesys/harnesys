import type { PackLayer, PackProps } from './agent-live-emoji-pack-parts';

export function catLayers({ prefix }: PackProps): PackLayer[] {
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
              width="38"
              height="64"
              rx="18"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect x="17" y="117" width="27" height="51" rx="13" fill={ref('body')} />
            <rect
              x="190"
              y="111"
              width="38"
              height="64"
              rx="18"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect x="195" y="117" width="27" height="51" rx="13" fill={ref('body')} />
          </g>
        </>
      ),
    },
    {
      id: 'ears',
      content: (
        <>
          <g filter={ref('shadow')}>
            <path
              d="M43 91 L42 31 Q42 13 59 22 L94 56 L146 56 L181 22 Q198 13 198 31 L197 91Z"
              fill={ref('body')}
              stroke="#063246"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <path
              d="M55 69 L54 35 Q54 28 62 34 L84 59Z M185 69 L186 35 Q186 28 178 34 L156 59Z"
              fill="#073b55"
              stroke="var(--pack-edge-dim)"
              strokeWidth="2"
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
              d="M31 117 Q31 52 120 49 Q209 52 209 117 L209 139 Q204 203 120 207 Q36 203 31 139Z"
              fill={ref('white')}
              stroke="#fff"
              strokeWidth="3"
            />
            <path
              d="M58 76 Q120 47 182 76"
              fill="none"
              stroke="#fff"
              strokeOpacity=".55"
              strokeWidth="7"
              strokeLinecap="round"
            />
          </g>
          <g>
            <rect
              x="47"
              y="82"
              width="146"
              height="101"
              rx="42"
              fill={ref('dark')}
              stroke="var(--pack-visor-stroke-2)"
              strokeWidth="4"
            />
            <path
              d="M106 157 Q120 167 134 157"
              fill="none"
              stroke="#54f5ff"
              strokeWidth="6"
              strokeLinecap="round"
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
              cy="124"
              rx="28.5"
              ry="28.5"
              fill="#0a789e"
              opacity=".5"
              filter={ref('soft')}
            />
            <circle cx="120" cy="124" r="25" fill="#54f5ff" filter={ref('glow')} />
            <circle cx="120" cy="124" r="13.0" fill="#03131f" />
            <circle cx="120" cy="124" r="7.2" fill="#061a2c" />
            <ellipse cx="128.2" cy="115.8" rx="5.0" ry="6.2" fill="#fff" />
          </g>
        </>
      ),
    },
  ];
}

export function orbitLayers({ prefix }: PackProps): PackLayer[] {
  const ref = (id: string) => `url(#${prefix}-${id})`;
  return [
    {
      id: 'ring-back',
      content: (
        <>
          <path
            d="M9 131 A111 25 0 0 1 231 131"
            transform="rotate(-18 120 131)"
            fill="none"
            stroke="#027b9d"
            strokeWidth="12"
            opacity=".65"
          />
          <path
            d="M9 127 A111 25 0 0 1 231 127"
            transform="rotate(-18 120 127)"
            fill="none"
            stroke="#54f5ff"
            strokeWidth="7"
            filter={ref('glow')}
          />
        </>
      ),
    },
    {
      id: 'mid',
      content: (
        <>
          <g filter={ref('shadow')}>
            <path
              d="M42 130 Q42 53 113 43 Q183 34 203 97 Q223 165 166 197 Q111 226 62 181 Q42 162 42 130Z"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="3"
            />
            <path
              d="M68 76 Q116 39 166 69"
              fill="none"
              stroke="var(--pack-hi)"
              strokeOpacity=".65"
              strokeWidth="8"
              strokeLinecap="round"
            />
            <path
              d="M68 175 Q120 210 172 174"
              fill="none"
              stroke="var(--pack-outline)"
              strokeOpacity=".5"
              strokeWidth="7"
            />
          </g>
          <g>
            <path
              d="M62 112 Q84 78 126 87 Q158 95 158 127 Q158 161 121 166 Q80 169 62 143 Q54 128 62 112Z"
              fill={ref('dark')}
              stroke="#0b4a61"
              strokeWidth="5"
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
            <path d="M170 58 L184 33" stroke="#063246" strokeWidth="8" strokeLinecap="round" />
            <circle
              cx="190"
              cy="23"
              r="12"
              fill={ref('body')}
              stroke="var(--pack-edge-2)"
              strokeWidth="2"
            />
            <ellipse cx="193" cy="19" rx="4" ry="3" fill="#fff" />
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
              d="M84 126 Q102 104 131 111 Q126 139 98 144Z"
              fill={ref('cyan')}
              filter={ref('glow')}
            />
          </g>
        </>
      ),
    },
    {
      id: 'ring-front',
      content: (
        <>
          <path
            d="M231 131 A111 25 0 0 1 9 131"
            transform="rotate(-18 120 131)"
            fill="none"
            stroke="#027b9d"
            strokeWidth="12"
            opacity=".65"
          />
          <path
            d="M231 127 A111 25 0 0 1 9 127"
            transform="rotate(-18 120 127)"
            fill="none"
            stroke="#54f5ff"
            strokeWidth="7"
            filter={ref('glow')}
          />
          <path
            d="M24 161 Q47 170 65 165"
            fill="none"
            stroke="#baffff"
            strokeWidth="2"
            opacity=".8"
          />
        </>
      ),
    },
  ];
}
