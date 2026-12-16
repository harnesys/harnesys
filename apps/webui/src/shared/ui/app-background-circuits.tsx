import type { CSSProperties } from 'react';

const LINE_STRONG = 'color-mix(in oklab, var(--foreground) 7%, transparent)';
const LINE_MEDIUM = 'color-mix(in oklab, var(--foreground) 4.5%, transparent)';
const LINE_SOFT = 'color-mix(in oklab, var(--foreground) 3.5%, transparent)';
const LIVE_LINE = 'color-mix(in oklab, var(--live) 22%, transparent)';
const LIVE_NODE = 'color-mix(in oklab, var(--live) 40%, transparent)';

const BUS_OFFSETS = [0, 14, 28, 42, 56];
const PAD_ROWS = [0, 1, 2, 3, 4, 5];
const DIE_FANOUT = [
  'M1244 620 V440 L1224 420 V100',
  'M1270 620 V416 L1250 396 V100',
  'M1296 620 V392 L1276 372 V100',
  'M1322 620 V368 L1302 348 V100',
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
          <path d="M0 150 H150 L210 210 H260" style={{ stroke: LINE_MEDIUM }} strokeWidth="1" />
          <path d="M0 300 H90 L140 350 H230" style={{ stroke: LINE_MEDIUM }} strokeWidth="1" />
          <path d="M60 0 V70 L110 120 H230" style={{ stroke: LINE_MEDIUM }} strokeWidth="1" />
          <path
            d="M1440 760 H1320 L1260 700 V640"
            style={{ stroke: LINE_STRONG }}
            strokeWidth="1"
          />
          <path d="M1440 620 H1360 L1300 560 H1240" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path
            d="M1300 900 V850 L1270 820 H1240"
            style={{ stroke: LINE_MEDIUM }}
            strokeWidth="1"
          />
          <path d="M0 700 H90 L150 640 H250" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path d="M1380 0 V160 L1340 200 H1240" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path d="M0 150 H150 L210 210 H260" style={{ stroke: LIVE_LINE }} strokeWidth="1.5" />
        </g>
        <circle cx="260" cy="210" r="3.5" style={{ fill: LIVE_NODE }} />
        <circle cx="1260" cy="640" r="3.5" style={{ fill: LIVE_NODE }} />
        <circle cx="230" cy="120" r="2.5" style={{ fill: LINE_STRONG }} />
        <circle cx="230" cy="350" r="2.5" style={{ fill: LINE_MEDIUM }} />
        <circle cx="1240" cy="560" r="2.5" style={{ fill: LINE_MEDIUM }} />
        <circle cx="1240" cy="820" r="2.5" style={{ fill: LINE_STRONG }} />
        <circle cx="250" cy="640" r="2.5" style={{ fill: LINE_MEDIUM }} />
        <circle cx="1240" cy="200" r="2.5" style={{ fill: LINE_MEDIUM }} />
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
              d="M1440 52 H1340 L1260 132 V360"
              style={{ stroke: index === 2 ? LIVE_LINE : LINE_MEDIUM }}
              strokeWidth={index === 2 ? '1.5' : '1'}
            />
          ))}
          {BUS_OFFSETS.map((offset, index) => (
            <path
              key={`bottom-${offset}`}
              transform={`translate(0 ${offset})`}
              d="M0 820 H120 L260 680 H360"
              style={{ stroke: index === 2 ? LINE_STRONG : LINE_SOFT }}
              strokeWidth="1"
            />
          ))}
        </g>
        <circle cx="1260" cy="388" r="3.5" style={{ fill: LIVE_NODE }} />
        <circle cx="360" cy="708" r="3" style={{ fill: LINE_STRONG }} />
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
          <path d="M1240 770 V900" style={{ stroke: LINE_MEDIUM }} strokeWidth="1" />
          <path d="M1290 770 V900" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
          <path d="M1340 770 V900" style={{ stroke: LINE_SOFT }} strokeWidth="1" />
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
        <circle cx="1250" cy="396" r="3" style={{ fill: LIVE_NODE }} />
      </svg>
      <Vignette />
    </>
  );
}
