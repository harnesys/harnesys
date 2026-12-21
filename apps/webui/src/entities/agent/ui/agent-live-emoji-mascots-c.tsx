import type { ReactNode } from 'react';
import type { AgentStatus } from '../model/agent';
import {
  GroundShadow,
  MascotEyeCore,
  MascotMouth,
  type MascotParts,
  Sparkles,
} from './agent-live-emoji-parts';

export function JellyMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eyes: ReactNode;
  if (closedEye) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <path className="agent-live-emoji__lid-line" d="M9.8 16.8 Q11.4 18.2 13 16.8" />
        <path className="agent-live-emoji__lid-line" d="M19 16.8 Q20.6 18.2 22.2 16.8" />
      </g>
    );
  } else {
    eyes = (
      <>
        <g className="agent-live-emoji__eye">
          <circle className="agent-live-emoji__sclera" cx="11.2" cy="16.8" r="3" />
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={11.4}
              cy={17}
              outerR={1.65}
              innerR={1}
              glintX={12}
              glintY={16.3}
              glintR={0.45}
            />
          </g>
        </g>
        <g className="agent-live-emoji__eye">
          <circle className="agent-live-emoji__sclera" cx="20.8" cy="16.8" r="3" />
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={20.6}
              cy={17}
              outerR={1.65}
              innerR={1}
              glintX={21.2}
              glintY={16.3}
              glintR={0.45}
            />
          </g>
        </g>
      </>
    );
  }
  return {
    back: (
      <>
        <GroundShadow />
        <g className="agent-live-emoji__tentacles">
          <path className="agent-live-emoji__line-soft" d="M9 21.6 C8.6 24 9.6 26 8.6 28.4" />
          <path
            className="agent-live-emoji__line-soft"
            d="M12.5 22.4 C12.1 24.8 13.1 27 12.2 29.2"
          />
          <path
            className="agent-live-emoji__line-soft"
            d="M16 22.8 C15.7 25.2 16.4 27.2 15.7 29.4"
          />
          <path
            className="agent-live-emoji__line-soft"
            d="M19.5 22.4 C19.9 24.8 18.9 27 19.8 29.2"
          />
          <path className="agent-live-emoji__line-soft" d="M23 21.6 C23.4 24 22.4 26 23.4 28.4" />
        </g>
      </>
    ),
    mid: (
      <path
        className="agent-live-emoji__soft"
        d="M5.9 20.7 C5.9 12.2 10.2 7.1 16 7.1 C21.8 7.1 26.1 12.2 26.1 20.7 C23.7 22.8 20 23.8 16 23.8 C12 23.8 8.3 22.8 5.9 20.7 Z"
      />
    ),
    face: (
      <>
        {eyes}
        {worried ? (
          <>
            <path className="agent-live-emoji__line-soft" d="M8.5 12.2 L12.4 13.5" />
            <path className="agent-live-emoji__line-soft" d="M23.5 12.2 L19.6 13.5" />
          </>
        ) : null}
        <MascotMouth state={state} />
        <rect
          className="agent-live-emoji__cheek"
          x="6.9"
          y="20.9"
          width="2.3"
          height="1.1"
          rx="0.55"
        />
        <rect
          className="agent-live-emoji__cheek"
          x="22.8"
          y="20.9"
          width="2.3"
          height="1.1"
          rx="0.55"
        />
      </>
    ),
    front: (
      <>
        <path className="agent-live-emoji__shine" d="M9.1 12.2 Q11.2 8.9 15 8.3" />
        <Sparkles />
      </>
    ),
  };
}

export function FoxMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eyes: ReactNode;
  if (closedEye) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <path className="agent-live-emoji__lid-line" d="M9.5 16.8 Q11.1 18.2 12.7 16.8" />
        <path className="agent-live-emoji__lid-line" d="M19.3 16.8 Q20.9 18.2 22.5 16.8" />
      </g>
    );
  } else {
    eyes = (
      <>
        <g className="agent-live-emoji__eye">
          <ellipse className="agent-live-emoji__sclera" cx="11.2" cy="16.8" rx="2.7" ry="3.2" />
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={11.4}
              cy={17}
              outerR={1.5}
              innerR={0.92}
              glintX={12}
              glintY={16.3}
              glintR={0.4}
            />
          </g>
        </g>
        <g className="agent-live-emoji__eye">
          <ellipse className="agent-live-emoji__sclera" cx="20.8" cy="16.8" rx="2.7" ry="3.2" />
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={20.6}
              cy={17}
              outerR={1.5}
              innerR={0.92}
              glintX={21.2}
              glintY={16.3}
              glintR={0.4}
            />
          </g>
        </g>
      </>
    );
  }
  let mouth: ReactNode;
  if (state === 'waiting') {
    mouth = <circle className="agent-live-emoji__mouth-o" cx="16" cy="23.2" r="1.05" />;
  } else if (worried) {
    mouth = <path className="agent-live-emoji__mouth" d="M13.8 24.3 Q16 22.5 18.2 24.3" />;
  } else if (closedEye) {
    mouth = <path className="agent-live-emoji__mouth" d="M14.4 23.9 Q16 24.3 17.6 23.9" />;
  } else {
    mouth = (
      <>
        <path className="agent-live-emoji__mouth" d="M16 21.5 Q14.9 23.3 13.2 22.8" />
        <path className="agent-live-emoji__mouth" d="M16 21.5 Q17.1 23.3 18.8 22.8" />
      </>
    );
  }
  return {
    back: (
      <>
        <GroundShadow />
        <path
          className="agent-live-emoji__soft agent-live-emoji__tail"
          d="M23.4 25.4 C29.4 25.2 31 20.2 28.8 17 C27.4 15.2 24.8 16.2 25.8 18.8 C26.6 20.6 25.4 22.8 22.8 23.4 Z"
        />
        <path className="agent-live-emoji__soft" d="M6.5 12.6 L7.3 4.7 L13.4 8.7 Z" />
        <path className="agent-live-emoji__soft" d="M25.5 12.6 L24.7 4.7 L18.6 8.7 Z" />
        <path className="agent-live-emoji__line-soft" d="M8 10 L8.3 6.8 L11.1 8.8" />
        <path className="agent-live-emoji__line-soft" d="M24 10 L23.7 6.8 L20.9 8.8" />
      </>
    ),
    mid: (
      <>
        <g className="agent-live-emoji__torso">
          <path
            className="agent-live-emoji__shell"
            d="M11.1 28 Q16 26.3 20.9 28 L24.2 34.4 H7.8 Z"
          />
        </g>
        <path
          className="agent-live-emoji__soft"
          d="M5.8 17.2 C5.8 11.7 10.1 8.3 16 8.3 C21.9 8.3 26.2 11.7 26.2 17.2 C26.2 22.3 22.1 26.4 16 26.4 C9.9 26.4 5.8 22.3 5.8 17.2 Z"
        />
        <path className="agent-live-emoji__soft" d="M5.9 17.8 L2.4 19.7 L6.6 21.1 Z" />
        <path className="agent-live-emoji__soft" d="M26.1 17.8 L29.6 19.7 L25.4 21.1 Z" />
      </>
    ),
    face: (
      <>
        {eyes}
        {worried ? (
          <>
            <path className="agent-live-emoji__line-soft" d="M8.5 12.3 L12.4 13.6" />
            <path className="agent-live-emoji__line-soft" d="M23.5 12.3 L19.6 13.6" />
          </>
        ) : null}
        <path className="agent-live-emoji__solid" d="M14.8 20 L17.2 20 L16 21.5 Z" />
        {mouth}
      </>
    ),
    front: (
      <>
        <path className="agent-live-emoji__line-soft" d="M5.4 19.2 L1.8 18.5" />
        <path className="agent-live-emoji__line-soft" d="M26.6 19.2 L30.2 18.5" />
        <path className="agent-live-emoji__shine" d="M9.3 12.2 Q11.5 10.3 14.4 10.1" />
      </>
    ),
  };
}
