import { Composition } from 'remotion';
import { Launch } from './Launch';
import { FlowTest } from './FlowTest';
import { FPS, TOTAL } from './timing';
import './fonts';

export const Root = () => (
  <>
    <Composition id="Launch" component={Launch} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />
    <Composition id="FlowTest" component={FlowTest} durationInFrames={600} fps={FPS} width={1920} height={1080} />
  </>
);
