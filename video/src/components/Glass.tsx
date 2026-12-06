import React from 'react';
import { useCurrentFrame } from 'remotion';
import { C, SPECTRUM } from '../theme';

/** A dark glass panel with a thin prismatic rim. */
export const Glass: React.FC<{ style?: React.CSSProperties; radius?: number; rim?: number; children?: React.ReactNode; tint?: string }> = ({
  style,
  radius = 18,
  rim = 1,
  children,
  tint = C.surface,
}) => (
  <div
    style={{
      position: 'relative',
      borderRadius: radius,
      background: `linear-gradient(180deg, rgba(255,255,255,.06), rgba(255,255,255,.015) 40%), ${tint}`,
      boxShadow: '0 50px 120px -40px rgba(0,0,0,.9), inset 0 1px 0 rgba(255,255,255,.12), inset 0 0 0 1px rgba(255,255,255,.06)',
      ...style,
    }}
  >
    {rim > 0 ? (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: radius,
          padding: 1,
          background: 'linear-gradient(125deg, rgba(255,190,150,.55), rgba(255,255,255,.04) 28%, rgba(255,255,255,.02) 62%, rgba(110,150,255,.5) 88%, rgba(80,224,208,.45))',
          WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
          opacity: rim,
          pointerEvents: 'none',
        }}
      />
    ) : null}
    {children}
  </div>
);

/** Text filled with the spectrum, which slowly slides along it. */
export const Spectral: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; speed?: number }> = ({ children, style, speed = 1 }) => {
  const f = useCurrentFrame();
  return (
    <span
      style={{
        backgroundImage: SPECTRUM,
        backgroundSize: '220% 100%',
        backgroundPosition: `${(f * 0.35 * speed) % 220}% 0`,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
        ...style,
      }}
    >
      {children}
    </span>
  );
};

/** Chromatic split for entrances: red and blue ghosts that converge as p → 1. */
export const split = (p: number, px = 14) => {
  const d = (1 - p) * px;
  return d < 0.2 ? undefined : `${d}px 0 rgba(255,70,110,${0.7 * (1 - p)}), ${-d}px 0 rgba(70,170,255,${0.7 * (1 - p)})`;
};

/** A macOS-style window. */
export const Window: React.FC<{ title: string; width: number; height: number; style?: React.CSSProperties; children: React.ReactNode; right?: React.ReactNode }> = ({
  title,
  width,
  height,
  style,
  children,
  right,
}) => (
  <Glass radius={16} style={{ width, height, overflow: 'hidden', ...style }}>
    <div style={{ height: 46, display: 'flex', alignItems: 'center', gap: 9, padding: '0 18px', borderBottom: `1px solid ${C.line}`, background: 'rgba(255,255,255,.025)' }}>
      {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
        <span key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c, opacity: 0.85 }} />
      ))}
      <span style={{ marginLeft: 16, fontFamily: '"Inter"', fontSize: 15, color: C.text3 }}>{title}</span>
      <span style={{ marginLeft: 'auto' }}>{right}</span>
    </div>
    <div style={{ position: 'relative', height: height - 46 }}>{children}</div>
  </Glass>
);
