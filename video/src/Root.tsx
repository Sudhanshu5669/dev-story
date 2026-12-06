import { Composition } from 'remotion';
import { Launch } from './Launch';
import { Hero, HERO } from './Hero';
import { FlowTest } from './FlowTest';
import { FPS, TOTAL } from './timing';
import './fonts';

export const Root = () => (
  <>
    <Composition id="Launch" component={Launch} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />
    <Composition id="LaunchVertical" component={Launch} durationInFrames={TOTAL} fps={FPS} width={1080} height={1920} />
    <Composition id="Hero" component={Hero} durationInFrames={HERO.frames} fps={FPS} width={HERO.width} height={HERO.height} />
    <Composition id="FlowTest" component={FlowTest} durationInFrames={600} fps={FPS} width={1920} height={1080} />
  </>
);
