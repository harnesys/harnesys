import type { ReactNode } from 'react';
import type { AgentStatus } from '../model/agent';
import {
  GroundShadow,
  MascotEyeCore,
  MascotMouth,
  type MascotParts,
  Sparkles,
} from './agent-live-emoji-parts';

export function AlienMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eyes: ReactNode;
  if (closedEye) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <path className="agent-live-emoji__lid-line" d="M9.4 18.6 Q11.2 20 13 18.6" />
        <path className="agent-live-emoji__lid-line" d="M19 18.6 Q20.8 20 22.6 18.6" />
      </g>
    );
  } else if (worried) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <ellipse className="agent-live-emoji__sclera" cx="11.4" cy="18.7" rx="2.3" ry="3.2" />
        <ellipse className="agent-live-emoji__sclera" cx="20.6" cy="18.7" rx="2.3" ry="3.2" />
        <g className="agent-live-emoji__iris">
          <circle className="agent-live-emoji__iris-inner" cx="11.8" cy="19.3" r="1.05" />
          <circle className="agent-live-emoji__iris-inner" cx="20.2" cy="19.3" r="1.05" />
        </g>
        <path className="agent-live-emoji__line-soft" d="M8.7 13.6 L12.9 15" />
        <path className="agent-live-emoji__line-soft" d="M23.3 13.6 L19.1 15" />
      </g>
    );
  } else {
    eyes = (
      <g className="agent-live-emoji__eye">
        <g className="agent-live-emoji__iris">
          <g transform="rotate(-18 11.4 18.3)">
            <ellipse className="agent-live-emoji__solid" cx="11.4" cy="18.3" rx="2.45" ry="4" />
            <circle className="agent-live-emoji__glint" cx="12.2" cy="16.8" r="0.65" />
          </g>
          <g transform="rotate(18 20.6 18.3)">
            <ellipse className="agent-live-emoji__solid" cx="20.6" cy="18.3" rx="2.45" ry="4" />
            <circle className="agent-live-emoji__glint" cx="21.4" cy="16.8" r="0.65" />
          </g>
        </g>
      </g>
    );
  }
  return {
    back: (
      <>
        <GroundShadow />
        <g className="agent-live-emoji__antenna">
          <path className="agent-live-emoji__stem" d="M11.6 10.8 Q10.6 7.4 9.4 5.8" />
          <path className="agent-live-emoji__stem" d="M20.4 10.8 Q21.4 7.4 22.6 5.8" />
          <circle className="agent-live-emoji__orb" cx="9.1" cy="5.1" r="1.85" />
          <circle className="agent-live-emoji__orb" cx="22.9" cy="5.1" r="1.85" />
          <circle className="agent-live-emoji__orb-glint" cx="9.6" cy="4.5" r="0.48" />
          <circle className="agent-live-emoji__orb-glint" cx="23.4" cy="4.5" r="0.48" />
        </g>
      </>
    ),
    mid: (
      <>
        <g className="agent-live-emoji__torso">
          <path className="agent-live-emoji__shell" d="M11 28 Q16 26.2 21 28 L24.4 34.4 H7.6 Z" />
          <circle className="agent-live-emoji__badge" cx="16" cy="30.7" r="1.7" />
          <circle className="agent-live-emoji__badge-dot" cx="16" cy="30.7" r="0.62" />
        </g>
        <ellipse className="agent-live-emoji__head-oval" cx="16" cy="18.4" rx="10.3" ry="8.6" />
      </>
    ),
    face: (
      <>
        {eyes}
        <MascotMouth state={state} />
      </>
    ),
    front: (
      <>
        <path className="agent-live-emoji__shine" d="M9 14.2 Q12 10.9 17.6 10.4" />
        <Sparkles />
      </>
    ),
  };
}

export function BlobMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eyes: ReactNode;
  if (closedEye) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <path className="agent-live-emoji__lid-line" d="M9.3 18.3 Q11 19.7 12.7 18.3" />
        <path className="agent-live-emoji__lid-line" d="M19.3 18.3 Q21 19.7 22.7 18.3" />
      </g>
    );
  } else {
    eyes = (
      <g className="agent-live-emoji__eye">
        <g className="agent-live-emoji__iris">
          <g>
            <circle className="agent-live-emoji__solid" cx="11.2" cy="18.1" r="2.55" />
            <circle className="agent-live-emoji__glint" cx="12" cy="17.2" r="0.68" />
          </g>
          <g>
            <circle className="agent-live-emoji__solid" cx="20.8" cy="18.1" r="2.55" />
            <circle className="agent-live-emoji__glint" cx="21.6" cy="17.2" r="0.68" />
          </g>
        </g>
        {worried ? (
          <>
            <path className="agent-live-emoji__line-soft" d="M8.7 14.5 L12.6 15.8" />
            <path className="agent-live-emoji__line-soft" d="M23.3 14.5 L19.4 15.8" />
          </>
        ) : null}
      </g>
    );
  }
  return {
    back: (
      <>
        <GroundShadow />
        <g className="agent-live-emoji__antenna">
          <path className="agent-live-emoji__stem" d="M16 8.8 Q15.6 6 16.6 4.6" />
          <path
            className="agent-live-emoji__soft"
            d="M16.5 5.2 Q18.7 3.1 21 4.4 Q19.3 6.6 16.5 5.2 Z"
          />
          <path
            className="agent-live-emoji__soft"
            d="M16 5.2 Q13.7 3.2 11.7 4.8 Q13.5 6.7 16 5.2 Z"
          />
        </g>
      </>
    ),
    mid: (
      <path
        className="agent-live-emoji__soft"
        d="M5.4 20.1 C5.1 13.2 9.2 8.7 16 8.7 C22.8 8.7 26.9 13.2 26.6 20.1 C26.5 24.8 23.5 27.6 19.4 27.6 H12.6 C8.5 27.6 5.5 24.8 5.4 20.1 Z"
      />
    ),
    face: (
      <>
        {eyes}
        <MascotMouth state={state} />
        <rect
          className="agent-live-emoji__cheek"
          x="6.6"
          y="21.2"
          width="2.5"
          height="1.2"
          rx="0.6"
        />
        <rect
          className="agent-live-emoji__cheek"
          x="22.9"
          y="21.2"
          width="2.5"
          height="1.2"
          rx="0.6"
        />
      </>
    ),
    front: (
      <>
        <path className="agent-live-emoji__shine" d="M9.1 15.1 Q10.8 11.8 14.5 10.9" />
        <Sparkles />
      </>
    ),
  };
}

export function OwlMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eyes: ReactNode;
  if (closedEye) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <circle className="agent-live-emoji__eye-disc" cx="11.2" cy="17.4" r="4.15" />
        <circle className="agent-live-emoji__eye-disc" cx="20.8" cy="17.4" r="4.15" />
        <path className="agent-live-emoji__lid-line" d="M9.5 17.5 Q11.2 19 12.9 17.5" />
        <path className="agent-live-emoji__lid-line" d="M19.1 17.5 Q20.8 19 22.5 17.5" />
      </g>
    );
  } else {
    eyes = (
      <>
        <circle className="agent-live-emoji__eye-disc" cx="11.2" cy="17.4" r="4.15" />
        <circle className="agent-live-emoji__eye-disc" cx="20.8" cy="17.4" r="4.15" />
        <g className="agent-live-emoji__eye">
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={11.4}
              cy={17.7}
              outerR={2.1}
              innerR={1.3}
              glintX={12.1}
              glintY={16.8}
              glintR={0.48}
            />
          </g>
        </g>
        <g className="agent-live-emoji__eye">
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={20.6}
              cy={17.7}
              outerR={2.1}
              innerR={1.3}
              glintX={21.3}
              glintY={16.8}
              glintR={0.48}
            />
          </g>
        </g>
        {worried ? (
          <>
            <path className="agent-live-emoji__line-soft" d="M7.4 13.4 L10.8 14.7" />
            <path className="agent-live-emoji__line-soft" d="M24.6 13.4 L21.2 14.7" />
          </>
        ) : null}
      </>
    );
  }
  let beak: ReactNode;
  if (state === 'waiting') {
    beak = <path className="agent-live-emoji__beak-open" d="M13.9 20.8 L18.1 20.8 L16 23.4 Z" />;
  } else if (worried) {
    beak = <path className="agent-live-emoji__solid" d="M14.1 21.4 L17.9 21.4 L16 23.4 Z" />;
  } else {
    beak = <path className="agent-live-emoji__solid" d="M14.1 20.2 L17.9 20.2 L16 22.6 Z" />;
  }
  return {
    back: (
      <>
        <GroundShadow />
        <path className="agent-live-emoji__soft" d="M7.1 12.4 L8.2 5.4 L13 8.6 Z" />
        <path className="agent-live-emoji__soft" d="M24.9 12.4 L23.8 5.4 L19 8.6 Z" />
        <path
          className="agent-live-emoji__soft agent-live-emoji__tail"
          d="M6.2 18.4 C3.1 19.1 2.2 22.6 4.3 25.2 C5.6 24 5.8 21.4 6.7 20.4 Z"
        />
        <path
          className="agent-live-emoji__soft agent-live-emoji__tail-flip"
          d="M25.8 18.4 C28.9 19.1 29.8 22.6 27.7 25.2 C26.4 24 26.2 21.4 25.3 20.4 Z"
        />
      </>
    ),
    mid: (
      <path
        className="agent-live-emoji__soft"
        d="M5.4 17.3 C5.4 10.8 9.8 6.6 16 6.6 C22.2 6.6 26.6 10.8 26.6 17.3 C26.6 23.4 22.1 27.5 16 27.5 C9.9 27.5 5.4 23.4 5.4 17.3 Z"
      />
    ),
    face: (
      <>
        {eyes}
        {beak}
      </>
    ),
    front: <path className="agent-live-emoji__shine" d="M8.8 12.1 Q11.4 8.8 15.6 8.3" />,
  };
}
