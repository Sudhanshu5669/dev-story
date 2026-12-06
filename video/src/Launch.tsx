import { AbsoluteFill, Audio, getStaticFiles, interpolate, staticFile } from 'remotion';
import { Backdrop, Finish } from './components/Backdrop';
import { Scene } from './components/Shell';
import { Agents } from './scenes/Agents';
import { Board } from './scenes/Board';
import { End } from './scenes/End';
import { Hook } from './scenes/Hook';
import { Levels } from './scenes/Levels';
import { Logo } from './scenes/Logo';
import { MapScene } from './scenes/Map';
import { Question } from './scenes/Question';
import { Research } from './scenes/Research';
import { Story } from './scenes/Story';
import { AUDIO_START, BAR, FPS, SCENES, SceneId, TOTAL } from './timing';

const VIEWS: Record<SceneId, React.FC> = {
  hook: Hook,
  question: Question,
  logo: Logo,
  research: Research,
  levels: Levels,
  board: Board,
  map: MapScene,
  story: Story,
  agents: Agents,
  end: End,
};

const TRACK = 'toul-instrumental.mp3';

export const Launch = () => {
  const hasTrack = getStaticFiles().some((f) => f.name === TRACK);
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <Backdrop />
      {SCENES.map((s, i) => {
        const View = VIEWS[s.id];
        return (
          <Scene key={s.id} id={s.id} from={s.from} frames={s.frames} first={i === 0} last={i === SCENES.length - 1}>
            <View />
          </Scene>
        );
      })}
      <Finish />
      {hasTrack ? (
        <Audio
          src={staticFile(TRACK)}
          startFrom={Math.round(AUDIO_START * FPS)}
          volume={(f) => interpolate(f, [0, 18, TOTAL - 14, TOTAL - 1], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })}
        />
      ) : null}
    </AbsoluteFill>
  );
};
