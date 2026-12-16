import type { CSSProperties } from 'react';

const LINE_STRONG = 'color-mix(in oklab, var(--foreground) 12%, transparent)';
const LINE_MEDIUM = 'color-mix(in oklab, var(--foreground) 8%, transparent)';
const LINE_SOFT = 'color-mix(in oklab, var(--foreground) 6%, transparent)';
const LIVE_LINE = 'color-mix(in oklab, var(--live) 45%, transparent)';
const LIVE_NODE = 'color-mix(in oklab, var(--live) 65%, transparent)';

const BUS_OFFSETS = [0, 14, 28, 42, 56];
const PAD_ROWS = [0, 1, 2, 3, 4, 5];
const DIE_FANOUT = [
  'M1244 620 V520 L1164 440 H1120',
  'M1270 620 V496 L1190 416 H1120',
  'M1296 620 V472 L1216 392 H1140',
  'M1322 620 V448 L1242 368 H1160',
];
const DIE_PINS = [1244, 1270, 1296, 1322];

function Layer({ style, className }: { style?: CSSProperties; className?: string }) {
  return (
    <div
      aria-hidden
      className={className ?? 'pointer-events-none absolute inset-0'}
      style={style}
    />
  );
}

function Vignette() {
  return (
    <Layer
      style={{
        backgroundImage:
          'radial-gradient(ellipse at 50% 50%, transparent 55%, var(--background) 115%)',
      }}
    />
  );
}

export function TracesBackground() {
  return (
    <>
      <svg
        aria-hidden
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full"
      >
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0 150 H200 L260 210 H360" style={{ stroke: LINE_MEDIUM }} strokeWidth="1" />
          <path d="M0 300 H120 L180 360 H300" style={{ stroke: LINE_MEDIUM }} strokeWidth="1" />
          <path d="M96 0 V100 L156 160 H300" style={{ stroke: LINE_MEDIUM }} strokeWidth="1" />
          <path
            d="M1440 760 H1280 L1220 700 H1140"
            style={{ stroke: LINE_STRONG }}
            strokeWidth="1"
          />
          <path d="M1440 620 H1340 L1280 560 H1180" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path
            d="M1280 900 V810 L1230 760 H1150"
            style={{ stroke: LINE_MEDIUM }}
            strokeWidth="1"
          />
          <path d="M0 700 H120 L180 640 H320" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path d="M1100 0 V100 L1040 160 H920" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path d="M0 150 H200 L260 210 H360" style={{ stroke: LIVE_LINE }} strokeWidth="1.5" />
        </g>
        <circle cx="360" cy="210" r="3.5" style={{ fill: LIVE_NODE }} />
        <circle cx="1140" cy="700" r="3.5" style={{ fill: LIVE_NODE }} />
        <circle cx="300" cy="160" r="2.5" style={{ fill: LINE_STRONG }} />
        <circle cx="300" cy="360" r="2.5" style={{ fill: LINE_MEDIUM }} />
        <circle cx="1180" cy="560" r="2.5" style={{ fill: LINE_MEDIUM }} />
        <circle cx="1150" cy="760" r="2.5" style={{ fill: LINE_STRONG }} />
        <circle cx="320" cy="640" r="2.5" style={{ fill: LINE_MEDIUM }} />
        <circle cx="920" cy="160" r="2.5" style={{ fill: LINE_MEDIUM }} />
      </svg>
      <Vignette />
    </>
  );
}

export function BusBackground() {
  return (
    <>
      <svg
        aria-hidden
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full"
      >
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {BUS_OFFSETS.map((offset, index) => (
            <path
              key={`top-${offset}`}
              transform={`translate(0 ${offset})`}
              d="M1440 52 H1200 L1100 152 H860"
              style={{ stroke: index === 2 ? LIVE_LINE : LINE_MEDIUM }}
              strokeWidth={index === 2 ? '1.5' : '1'}
            />
          ))}
          {BUS_OFFSETS.map((offset, index) => (
            <path
              key={`bottom-${offset}`}
              transform={`translate(0 ${offset})`}
              d="M0 820 H260 L420 660 H560"
              style={{ stroke: index === 2 ? LINE_STRONG : LINE_SOFT }}
              strokeWidth="1"
            />
          ))}
        </g>
        <circle cx="860" cy="180" r="3.5" style={{ fill: LIVE_NODE }} />
        <circle cx="560" cy="688" r="3" style={{ fill: LINE_STRONG }} />
      </svg>
      <Vignette />
    </>
  );
}

export function PadsBackground() {
  return (
    <>
      <svg
        aria-hidden
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full"
      >
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {PAD_ROWS.map((row) => (
            <g key={`left-${row}`}>
              <path
                d={`M66 ${204 + row * 18} H${140 + (row % 2) * 24}`}
                style={{ stroke: LINE_MEDIUM }}
                strokeWidth="1"
              />
              <circle
                cx={140 + (row % 2) * 24}
                cy={204 + row * 18}
                r="2.5"
                style={{ fill: row === 2 ? LIVE_NODE : LINE_STRONG }}
              />
            </g>
          ))}
          {PAD_ROWS.map((row) => (
            <g key={`right-${row}`}>
              <path
                d={`M1374 ${580 + row * 18} H${1300 - (row % 2) * 24}`}
                style={{ stroke: row === 3 ? LIVE_LINE : LINE_SOFT }}
                strokeWidth="1"
              />
              <circle
                cx={1300 - (row % 2) * 24}
                cy={580 + row * 18}
                r="2.5"
                style={{ fill: LINE_STRONG }}
              />
            </g>
          ))}
          {PAD_ROWS.slice(0, 4).map((row) => (
            <g key={`bottom-${row}`}>
              <path
                d={`M${64 + row * 18} 850 V${790 - (row % 2) * 20}`}
                style={{ stroke: LINE_MEDIUM }}
                strokeWidth="1"
              />
              <circle
                cx={64 + row * 18}
                cy={790 - (row % 2) * 20}
                r="2.5"
                style={{ fill: LINE_STRONG }}
              />
            </g>
          ))}
        </g>
        <g>
          {PAD_ROWS.map((row) => (
            <rect
              key={`pad-left-${row}`}
              x="36"
              y={200 + row * 18}
              width="30"
              height="9"
              rx="2"
              style={{ fill: row === 2 ? LIVE_NODE : LINE_STRONG }}
            />
          ))}
          {PAD_ROWS.map((row) => (
            <rect
              key={`pad-right-${row}`}
              x="1374"
              y={576 + row * 18}
              width="30"
              height="9"
              rx="2"
              style={{ fill: LINE_MEDIUM }}
            />
          ))}
          {PAD_ROWS.slice(0, 4).map((row) => (
            <rect
              key={`pad-bottom-${row}`}
              x={64 + row * 18}
              y="850"
              width="9"
              height="30"
              rx="2"
              style={{ fill: LINE_MEDIUM }}
            />
          ))}
        </g>
      </svg>
      <Vignette />
    </>
  );
}

export function DieBackground() {
  return (
    <>
      <svg
        aria-hidden
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full"
      >
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1210 620 H1360 V770 H1210 Z" style={{ stroke: LINE_STRONG }} strokeWidth="1" />
          <path d="M1244 654 H1326 V736 H1244 Z" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          {DIE_FANOUT.map((d, index) => (
            <path
              key={d}
              d={d}
              style={{ stroke: index === 1 ? LIVE_LINE : LINE_MEDIUM }}
              strokeWidth={index === 1 ? '1.5' : '1'}
            />
          ))}
          <path
            d="M1210 660 H1160 L1130 690 V860"
            style={{ stroke: LINE_MEDIUM }}
            strokeWidth="1"
          />
          <path d="M1210 700 H1180 L1156 724 V900" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path d="M1210 740 H1200 L1178 762 V900" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          {DIE_PINS.map((x) => (
            <rect
              key={`pad-${x}`}
              x={x - 4}
              y="612"
              width="8"
              height="16"
              rx="1.5"
              style={{ fill: LINE_STRONG }}
            />
          ))}
        </g>
        <circle cx="1285" cy="695" r="4" style={{ fill: LIVE_NODE }} />
        <circle cx="1120" cy="416" r="3" style={{ fill: LIVE_NODE }} />
        <circle cx="1130" cy="860" r="2.5" style={{ fill: LINE_STRONG }} />
      </svg>
      <Vignette />
    </>
  );
}
