import React from 'react';
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from 'remotion';
import { clamp, ease, SceneSpeed, useLayout } from '../lib';

export const T = 12; // half the cross-transition, in frames

/**
 * Places a scene on the timeline with a cross-transition on each side. Scenes pass through
 * ribbed glass: vertical flutes refract them sideways while they blur and fade.
 * Inside, useCurrentFrame() is 0 on the scene's first downbeat.
 */
export const Scene: React.FC<{ from: number; frames: number; first?: boolean; last?: boolean; id: string; speed?: number; children: React.ReactNode }> = ({
  from,
  frames,
  first,
  last,
  id,
  speed = 1,
  children,
}) => {
  const start = first ? from : from - T;
  const dur = frames + (first ? 0 : T) + (last ? 0 : T);
  return (
    <Sequence from={start} durationInFrames={dur} name={id}>
      <Fade id={id} lead={first ? 0 : T} frames={frames} last={!!last}>
        <Sequence from={first ? 0 : T} layout="none">
          <SceneSpeed.Provider value={speed}>
            <Stage>{children}</Stage>
          </SceneSpeed.Provider>
        </Sequence>
      </Fade>
    </Sequence>
  );
};

/** The 1920x1080 stage every scene is drawn on; scaled into the middle of a tall frame. */
const Stage: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const L = useLayout();
  if (!L.vertical) return <>{children}</>;
  return <div style={{ position: 'absolute', left: L.x, top: L.y, width: 1920, height: 1080, transform: `scale(${L.s})`, transformOrigin: '0 0' }}>{children}</div>;
};

const Fade: React.FC<{ id: string; lead: number; frames: number; last: boolean; children: React.ReactNode }> = ({ id, lead, frames, last, children }) => {
  const f = useCurrentFrame();
  const inP = lead ? interpolate(f, [0, lead * 2], [0, 1], { ...clamp, easing: ease }) : 1;
  const outStart = lead + frames - T;
  const outP = last ? 0 : interpolate(f, [outStart, outStart + T * 2], [0, 1], { ...clamp, easing: ease });
  const opacity = Math.min(inP, 1 - outP);
  const amount = Math.max(1 - inP, outP);
  const scale = (1 - (1 - inP) * 0.04) * (1 + outP * 0.05);
  const blur = amount * 10;
  const ribs = amount * 120;
  const fid = `ribs-${id}`;
  return (
    <AbsoluteFill style={{ opacity, transform: `scale(${scale})` }}>
      {amount > 0.01 ? (
        <svg width="0" height="0" style={{ position: 'absolute' }}>
          <filter id={fid} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.022 0.00001" numOctaves="2" seed="7" result="n" />
            <feColorMatrix in="n" type="matrix" values="1 0 0 0 0  0 0 0 0 .5  0 0 0 0 0  0 0 0 0 1" result="m" />
            <feDisplacementMap in="SourceGraphic" in2="m" scale={ribs} xChannelSelector="R" yChannelSelector="G" result="d" />
            <feGaussianBlur in="d" stdDeviation={`${blur} ${blur * 0.3}`} />
          </filter>
        </svg>
      ) : null}
      <AbsoluteFill style={{ filter: amount > 0.01 ? `url(#${fid})` : undefined }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};
