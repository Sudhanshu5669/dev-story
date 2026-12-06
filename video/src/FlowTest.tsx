import { AbsoluteFill } from 'remotion';
import { Flow } from './components/Flow';

// Scratch composition for tuning the shader: four presets side by side.
export const FlowTest = () => (
  <AbsoluteFill style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' }}>
    {[
      { focus: [0.1, 0.05], gain: 1, spread: 0.8, rib: 0, burst: 0, angle: -0.35 },
      { focus: [0.5, -0.25], gain: 0.75, spread: 1.6, rib: 0, burst: 0, angle: 0.5 },
      { focus: [0, 0], gain: 0.45, spread: 1.5, rib: 0, burst: 1, angle: 0 },
      { focus: [0.1, 0.05], gain: 1, spread: 0.8, rib: 1, burst: 0, angle: -0.35 },
    ].map((s, i) => (
      <div key={i} style={{ position: 'relative', overflow: 'hidden' }}>
        <Flow {...(s as any)} width={960} height={540} />
      </div>
    ))}
  </AbsoluteFill>
);
