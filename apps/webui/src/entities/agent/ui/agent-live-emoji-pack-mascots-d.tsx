import type { PackLayer, PackProps } from './agent-live-emoji-pack-parts';

export function targetLayers({ prefix }: PackProps): PackLayer[] {
  const ref = (id: string) => `url(#${prefix}-${id})`;
  return [
    {
      id: 'mid',
      content: (
        <>
          <g filter={ref('shadow')}>
            <rect
              x="30"
              y="43"
              width="180"
              height="165"
              rx="57"
              fill={ref('white')}
              stroke="#fff"
              strokeWidth="3"
            />
            <path
              d="M69 56 Q120 35 171 56"
              fill="none"
              stroke="#fff"
              strokeOpacity=".65"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M87 201 Q120 216 153 201"
              fill={ref('body')}
              stroke="var(--pack-outline)"
              strokeWidth="3"
            />
            <rect
              x="12"
              y="109"
              width="42"
              height="68"
              rx="20"
              fill={ref('body')}
              stroke="#062c3c"
              strokeWidth="5"
            />
            <rect
              x="186"
              y="109"
              width="42"
              height="68"
              rx="20"
              fill={ref('body')}
              stroke="#062c3c"
              strokeWidth="5"
            />
          </g>
          <g>
            <rect
              x="47"
              y="77"
              width="146"
              height="112"
              rx="25"
              fill={ref('dark')}
              stroke="var(--pack-visor-stroke)"
              strokeWidth="4"
            />
            <path
              d="M77 101 H67 Q59 101 59 111 V151 Q59 161 69 161 H78 M163 101 H173 Q181 101 181 111 V151 Q181 161 171 161 H162"
              fill="none"
              stroke="#54f5ff"
              strokeWidth="6"
              strokeLinecap="round"
              filter={ref('glow')}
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
            <rect
              x="92"
              y="37"
              width="56"
              height="20"
              rx="10"
              fill={ref('body')}
              stroke="var(--pack-outline)"
              strokeWidth="3"
            />
            <path
              d="M103 42 Q120 36 137 42"
              stroke="#fff"
              strokeOpacity=".7"
              strokeWidth="3"
              fill="none"
              strokeLinecap="round"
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
            <path
              d="M111 171 Q120 178 129 171"
              fill="none"
              stroke="#54f5ff"
              strokeWidth="5"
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
              cy="132"
              rx="22.8"
              ry="22.8"
              fill="#0a789e"
              opacity=".5"
              filter={ref('soft')}
            />
            <circle cx="120" cy="132" r="20" fill="#54f5ff" filter={ref('glow')} />
            <circle cx="120" cy="132" r="10.4" fill="#03131f" />
            <circle cx="120" cy="132" r="5.8" fill="#061a2c" />
            <ellipse cx="126.6" cy="125.4" rx="4.0" ry="5.0" fill="#fff" />
          </g>
        </>
      ),
    },
  ];
}

export function bunnyLayers({ prefix }: PackProps): PackLayer[] {
  const ref = (id: string) => `url(#${prefix}-${id})`;
  return [
    {
      id: 'back',
      content: (
        <>
          <g filter={ref('shadow')}>
            <rect
              x="12"
              y="119"
              width="40"
              height="62"
              rx="19"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect x="18" y="125" width="27" height="50" rx="13" fill={ref('body')} />
            <rect
              x="188"
              y="119"
              width="40"
              height="62"
              rx="19"
              fill="#052538"
              stroke="#06111c"
              strokeWidth="5"
            />
            <rect x="195" y="125" width="27" height="50" rx="13" fill={ref('body')} />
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
              d="M49 100 Q35 65 38 29 Q40 10 57 17 Q81 26 88 78 L87 101Z"
              fill={ref('body')}
              stroke="#063246"
              strokeWidth="5"
            />
            <path d="M57 77 Q48 46 52 29 Q68 39 75 78Z" fill="var(--pack-soft)" opacity=".75" />
            <path
              d="M191 100 Q205 65 202 29 Q200 10 183 17 Q159 26 152 78 L153 101Z"
              fill={ref('body')}
              stroke="#063246"
              strokeWidth="5"
            />
            <path
              d="M183 77 Q192 46 188 29 Q172 39 165 78Z"
              fill="var(--pack-soft)"
              opacity=".75"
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
              d="M31 135 Q31 65 120 65 Q209 65 209 135 L209 145 Q205 208 120 211 Q35 208 31 145Z"
              fill={ref('white')}
              stroke="#fff"
              strokeWidth="3"
            />
            <path
              d="M65 87 Q120 66 175 87"
              fill="none"
              stroke="#fff"
              strokeOpacity=".6"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M91 72 Q120 60 149 72"
              fill="none"
              stroke="var(--pack-light)"
              strokeWidth="10"
              strokeLinecap="round"
            />
          </g>
          <g>
            <rect
              x="48"
              y="96"
              width="144"
              height="91"
              rx="42"
              fill={ref('dark')}
              stroke="var(--pack-visor-stroke)"
              strokeWidth="4"
            />
            <path
              d="M107 161 Q120 171 133 161"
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
              cy="130"
              rx="27.4"
              ry="27.4"
              fill="#0a789e"
              opacity=".5"
              filter={ref('soft')}
            />
            <circle cx="120" cy="130" r="24" fill="#54f5ff" filter={ref('glow')} />
            <circle cx="120" cy="130" r="12.5" fill="#03131f" />
            <circle cx="120" cy="130" r="7.0" fill="#061a2c" />
            <ellipse cx="127.9" cy="122.1" rx="4.8" ry="6.0" fill="#fff" />
          </g>
        </>
      ),
    },
  ];
}
