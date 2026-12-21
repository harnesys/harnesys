import type { ReactNode } from 'react';
import type { AgentStatus } from '../model/agent';
import {
  GroundShadow,
  MascotEyeCore,
  MascotMouth,
  type MascotParts,
  Sparkles,
} from './agent-live-emoji-parts';

export function RobotMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eye: ReactNode;
  if (closedEye) {
    eye = (
      <g className="agent-live-emoji__eye">
        <path className="agent-live-emoji__lid-line" d="M10.4 16.8 Q16 19.8 21.6 16.8" />
      </g>
    );
  } else if (worried) {
    eye = (
      <g className="agent-live-emoji__eye">
        <ellipse className="agent-live-emoji__sclera" cx="16" cy="16.6" rx="5.8" ry="4.2" />
        <g className="agent-live-emoji__iris">
          <MascotEyeCore
            cx={16}
            cy={17}
            outerR={2.5}
            innerR={1.55}
            glintX={17}
            glintY={15.9}
            glintR={0.62}
          />
        </g>
        <path className="agent-live-emoji__lid" d="M10.1 14.4 L21.9 16.1" />
      </g>
    );
  } else {
    eye = (
      <g className="agent-live-emoji__eye">
        <circle className="agent-live-emoji__sclera" cx="16" cy="16.5" r="6" />
        <g className="agent-live-emoji__iris">
          <MascotEyeCore
            cx={16}
            cy={16.5}
            outerR={3.1}
            innerR={2}
            glintX={17.05}
            glintY={15.35}
            glintR={0.78}
          />
        </g>
      </g>
    );
  }
  return {
    back: (
      <>
        <GroundShadow />
        <rect
          className="agent-live-emoji__ear"
          x="1.9"
          y="14.8"
          width="4.5"
          height="9.4"
          rx="2.25"
        />
        <rect
          className="agent-live-emoji__ear"
          x="25.6"
          y="14.8"
          width="4.5"
          height="9.4"
          rx="2.25"
        />
        <path className="agent-live-emoji__ear-line" d="M4.15 16.9 V22.1" />
        <path className="agent-live-emoji__ear-line" d="M27.85 16.9 V22.1" />
        <g className="agent-live-emoji__antenna">
          <path className="agent-live-emoji__stem" d="M16.8 9.2 C16.8 7.2 17.5 5.9 19.1 5.2" />
          <circle className="agent-live-emoji__orb" cx="20.2" cy="4.8" r="2.15" />
          <circle className="agent-live-emoji__orb-glint" cx="20.9" cy="4.1" r="0.55" />
        </g>
      </>
    ),
    mid: (
      <>
        <g className="agent-live-emoji__torso">
          <path
            className="agent-live-emoji__shell"
            d="M10.3 28.1 Q16 26.2 21.7 28.1 L25 34.4 H7 Z"
          />
          <path className="agent-live-emoji__seam" d="M12.9 28.4 Q16 30.4 19.1 28.4" />
          <circle className="agent-live-emoji__badge" cx="16" cy="30.9" r="1.75" />
          <circle className="agent-live-emoji__badge-dot" cx="16" cy="30.9" r="0.65" />
        </g>
        <rect
          className="agent-live-emoji__head"
          x="5.1"
          y="8.6"
          width="21.8"
          height="18.1"
          rx="9.05"
        />
      </>
    ),
    face: (
      <>
        {eye}
        <MascotMouth state={state} />
        <rect
          className="agent-live-emoji__cheek"
          x="7.5"
          y="21.6"
          width="2.4"
          height="1.15"
          rx="0.575"
        />
        <rect
          className="agent-live-emoji__cheek"
          x="22.1"
          y="21.6"
          width="2.4"
          height="1.15"
          rx="0.575"
        />
      </>
    ),
    front: <path className="agent-live-emoji__shine" d="M8.8 13.2 Q12.2 10.2 18.2 10.3" />,
  };
}

export function CatMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eyes: ReactNode;
  if (closedEye) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <path className="agent-live-emoji__lid-line" d="M9.6 17 Q11.2 18.4 12.8 17" />
        <path className="agent-live-emoji__lid-line" d="M19.2 17 Q20.8 18.4 22.4 17" />
      </g>
    );
  } else {
    eyes = (
      <>
        <g className="agent-live-emoji__eye">
          <ellipse className="agent-live-emoji__sclera" cx="11.2" cy="16.9" rx="2.8" ry="3.3" />
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={11.4}
              cy={17.1}
              outerR={1.55}
              innerR={0.95}
              glintX={12}
              glintY={16.4}
              glintR={0.42}
            />
          </g>
        </g>
        <g className="agent-live-emoji__eye">
          <ellipse className="agent-live-emoji__sclera" cx="20.8" cy="16.9" rx="2.8" ry="3.3" />
          <g className="agent-live-emoji__iris">
            <MascotEyeCore
              cx={20.6}
              cy={17.1}
              outerR={1.55}
              innerR={0.95}
              glintX={21.2}
              glintY={16.4}
              glintR={0.42}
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
    mouth = <path className="agent-live-emoji__mouth" d="M13.8 24.3 Q16 22.4 18.2 24.3" />;
  } else if (closedEye) {
    mouth = <path className="agent-live-emoji__mouth" d="M14.4 23.9 Q16 24.3 17.6 23.9" />;
  } else {
    mouth = (
      <>
        <path className="agent-live-emoji__mouth" d="M16 21.4 Q14.9 23.2 13.2 22.7" />
        <path className="agent-live-emoji__mouth" d="M16 21.4 Q17.1 23.2 18.8 22.7" />
      </>
    );
  }
  return {
    back: (
      <>
        <GroundShadow />
        <path
          className="agent-live-emoji__soft agent-live-emoji__tail"
          d="M23.8 27.2 C28.8 27.6 30.2 23.6 28.2 21.4 C27 20.2 25.2 20.8 25.5 22.4 C25.8 23.6 24.8 24.6 23 24.8 Z"
        />
        <path className="agent-live-emoji__soft" d="M7.3 12.2 L8.7 5.5 L13.6 8.9 Z" />
        <path className="agent-live-emoji__soft" d="M24.7 12.2 L23.3 5.5 L18.4 8.9 Z" />
        <path className="agent-live-emoji__line-soft" d="M8.6 10.2 L9.1 7.7 L11.2 9.2" />
        <path className="agent-live-emoji__line-soft" d="M23.4 10.2 L22.9 7.7 L20.8 9.2" />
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
          d="M5.8 17.3 C5.8 11.8 10.1 8.5 16 8.5 C21.9 8.5 26.2 11.8 26.2 17.3 C26.2 23 22 26.9 16 26.9 C10 26.9 5.8 23 5.8 17.3 Z"
        />
      </>
    ),
    face: (
      <>
        {eyes}
        {worried ? (
          <>
            <path className="agent-live-emoji__line-soft" d="M8.6 12.5 L12.5 13.8" />
            <path className="agent-live-emoji__line-soft" d="M23.4 12.5 L19.5 13.8" />
          </>
        ) : null}
        <path className="agent-live-emoji__solid" d="M14.9 20.1 L17.1 20.1 L16 21.4 Z" />
        {mouth}
      </>
    ),
    front: (
      <>
        <path className="agent-live-emoji__line-soft" d="M5.5 19.3 L1.7 18.5" />
        <path className="agent-live-emoji__line-soft" d="M5.7 21.6 L1.9 22" />
        <path className="agent-live-emoji__line-soft" d="M26.5 19.3 L30.3 18.5" />
        <path className="agent-live-emoji__line-soft" d="M26.3 21.6 L30.1 22" />
        <path className="agent-live-emoji__shine" d="M9.2 12.2 Q11.4 10.3 14.3 10.1" />
      </>
    ),
  };
}

export function GhostMascot({ state }: { state: AgentStatus }): MascotParts {
  const closedEye = state === 'offline';
  const worried = state === 'error';
  let eyes: ReactNode;
  if (closedEye) {
    eyes = (
      <g className="agent-live-emoji__eye">
        <path className="agent-live-emoji__lid-line" d="M10.6 16.2 Q12.1 17.6 13.6 16.2" />
        <path className="agent-live-emoji__lid-line" d="M18.4 16.2 Q19.9 17.6 21.4 16.2" />
      </g>
    );
  } else {
    eyes = (
      <g className="agent-live-emoji__eye">
        <g className="agent-live-emoji__iris">
          <rect
            className="agent-live-emoji__solid"
            x="10.7"
            y="13.4"
            width="2.7"
            height="5.8"
            rx="1.35"
          />
          <rect
            className="agent-live-emoji__solid"
            x="18.6"
            y="13.4"
            width="2.7"
            height="5.8"
            rx="1.35"
          />
        </g>
        {worried ? (
          <>
            <path className="agent-live-emoji__line-soft" d="M9.7 11.6 L13.4 12.8" />
            <path className="agent-live-emoji__line-soft" d="M22.3 11.6 L18.6 12.8" />
          </>
        ) : null}
      </g>
    );
  }
  return {
    back: (
      <>
        <GroundShadow />
        <path
          className="agent-live-emoji__line-soft agent-live-emoji__tail"
          d="M6.4 16.4 C3.4 16.8 2.8 19.6 4.4 21.2"
        />
        <path
          className="agent-live-emoji__line-soft agent-live-emoji__tail-flip"
          d="M25.6 16.4 C28.6 16.8 29.2 19.6 27.6 21.2"
        />
      </>
    ),
    mid: (
      <path
        className="agent-live-emoji__soft"
        d="M5.6 17 C5.6 10.1 10.1 6 16 6 C21.9 6 26.4 10.1 26.4 17 V25.9 Q23.7 24.2 21 25.9 Q18.5 27.3 16 25.9 Q13.5 27.3 11 25.9 Q8.3 24.2 5.6 25.9 Z"
      />
    ),
    face: (
      <>
        {eyes}
        <MascotMouth state={state} />
        <rect
          className="agent-live-emoji__cheek"
          x="7.2"
          y="20.9"
          width="2.3"
          height="1.1"
          rx="0.55"
        />
        <rect
          className="agent-live-emoji__cheek"
          x="22.5"
          y="20.9"
          width="2.3"
          height="1.1"
          rx="0.55"
        />
      </>
    ),
    front: (
      <>
        <path className="agent-live-emoji__shine" d="M9.4 11.4 Q11.7 8.6 15.1 8.1" />
        <Sparkles />
      </>
    ),
  };
}
