import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Window } from '../components/Glass';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, easeInOut, prog } from '../lib';

const PROMPT = 'build a text-to-speech layer for my voicebot. ElevenLabs and Azure.';

// files the agent writes, in order, with the lines each adds
const FILES: [string, string, number][] = [
  ['config', 'settings.py', 96],
  ['tts', 'base.py', 182],
  ['tts', 'http.py', 241],
  ['tts', 'elevenlabs.py', 318],
  ['tts', 'azure.py', 296],
  ['audio', 'transcode.py', 174],
  ['tts', 'registry.py', 133],
  ['tts', 'fake.py', 88],
  ['tests', 'test_contract.py', 402],
  ['tests', 'test_http.py', 254],
];
const TOTAL_LINES = 2184;

const CODE = [
  'class TTSProvider(ABC):',
  '    """One contract every vendor adapter speaks."""',
  '',
  '    @abstractmethod',
  '    async def stream(self, text: str, voice: Voice)',
  '            -> AsyncIterator[AudioChunk]: ...',
  '',
  '    async def synthesize(self, text, voice) -> bytes:',
  '        return b"".join([c.pcm async for c in',
  '                         self.stream(text, voice)])',
  '',
  'class HttpClient:',
  '    def __init__(self, base_url, retries=3):',
  '        self.base_url = base_url',
  '        self.retries = retries',
  '',
  '    async def post(self, path, **kw):',
  '        for attempt in range(self.retries + 1):',
  '            res = await self._send("POST", path, **kw)',
  '            if res.status in (429, 500, 502, 503):',
  '                await backoff(attempt, jitter=0.2)',
  '                continue',
  '            return raise_for_status(res)',
  '',
  'class ElevenLabsTTS(TTSProvider):',
  '    async def stream(self, text, voice):',
  '        async with self.http.stream("POST",',
  '                f"/v1/text-to-speech/{voice.id}/stream",',
  '                json={"text": text}) as res:',
  '            async for mp3 in res.aiter_bytes():',
  '                for pcm in self.decoder.feed(mp3):',
  '                    yield AudioChunk(pcm, rate=16_000)',
];

const KW = /^(class|async|def|for|in|if|return|await|continue|with|as|yield|raise)$/;
function paint(line: string) {
  return line.split(/(\s+|[()[\],:.=]|"[^"]*"|f"[^"]*")/).map((t, i) => {
    let color: string = C.text2;
    if (KW.test(t)) color = '#FF8A6A';
    else if (/^f?"/.test(t)) color = '#B7E4A8';
    else if (/^\d/.test(t)) color = '#FFC077';
    else if (/^[A-Z]\w+/.test(t)) color = '#9DB4FF';
    else if (t.startsWith('@')) color = '#E08BFF';
    return (
      <span key={i} style={{ color }}>
        {t}
      </span>
    );
  });
}

export const Hook = () => {
  const f = useCurrentFrame();
  const typed = Math.floor(interpolate(f, [beat(0.25), beat(3.5)], [0, PROMPT.length], clamp));
  const workStart = beat(4);
  const per = beat(1.05);
  const nFiles = Math.max(0, Math.min(FILES.length, Math.floor((f - workStart) / per) + 1));
  const active = f >= workStart ? Math.min(FILES.length - 1, Math.floor((f - workStart) / per)) : -1;
  const linesDone = Math.round(interpolate(f, [workStart, workStart + per * FILES.length], [0, TOTAL_LINES], clamp));
  const codeShown = f >= workStart ? Math.floor((f - workStart) / 2.2) : 0;
  const tests = f > workStart + per * 8 ? Math.min(24, Math.floor((f - workStart - per * 8) / 3)) : 0;

  const cam = interpolate(f, [0, beat(16)], [0, 1], { ...clamp, easing: easeInOut });
  const caret = Math.floor(f / 14) % 2 === 0;
  const folders = ['config', 'tts', 'audio', 'tests'];

  return (
    <AbsoluteFill style={{ perspective: 2200, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ transform: `translateZ(${-200 + cam * 150}px) rotateX(${12 - cam * 8}deg) rotateY(${-16 + cam * 12}deg) rotateZ(${-1.5 + cam}deg)` }}>
        <Window
          title="voicebot"
          width={1640}
          height={880}
          right={
            <span style={{ fontFamily: F.mono, fontSize: 15, color: C.text3 }}>
              <span style={{ color: f >= workStart ? C.green : C.text3 }}>●</span> {f >= workStart ? 'agent working' : 'agent idle'}
            </span>
          }
        >
          <div style={{ display: 'flex', height: '100%', fontFamily: F.mono }}>
            {/* explorer */}
            <div style={{ width: 300, borderRight: `1px solid ${C.line}`, padding: '20px 0', fontSize: 16.5 }}>
              <div style={{ padding: '0 22px 14px', fontSize: 13, letterSpacing: 2, color: C.text3 }}>EXPLORER · VOICEBOT</div>
              {folders.map((dir) => {
                const files = FILES.map((x, i) => [...x, i] as const).filter(([d, , , i]) => d === dir && i < nFiles);
                return (
                  <div key={dir}>
                    <div style={{ padding: '5px 22px', color: C.text2 }}>▾ {dir}/</div>
                    {files.map(([, name, lines, i]) => {
                      const p = prog(f, workStart + i * per, 10);
                      const on = i === active;
                      return (
                        <div
                          key={name}
                          style={{
                            display: 'flex',
                            padding: '5px 22px 5px 42px',
                            opacity: p,
                            transform: `translateX(${(1 - p) * -14}px)`,
                            background: on ? 'linear-gradient(90deg, rgba(123,123,255,.22), rgba(79,224,208,.05))' : 'transparent',
                            boxShadow: on ? 'inset 2px 0 0 #9DB4FF' : 'none',
                            color: on ? C.text : C.text2,
                          }}
                        >
                          {name}
                          <span style={{ marginLeft: 'auto', color: C.green, fontSize: 14 }}>+{lines}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {/* editor */}
            <div style={{ width: 760, borderRight: `1px solid ${C.line}`, display: 'flex', flexDirection: 'column' }}>
              <div style={{ height: 44, display: 'flex', alignItems: 'center', padding: '0 20px', borderBottom: `1px solid ${C.line}`, fontSize: 15, color: C.text2, gap: 10 }}>
                <span style={{ color: C.text }}>{active >= 0 ? `${FILES[active][0]}/${FILES[active][1]}` : 'untitled'}</span>
                {active >= 0 ? <span style={{ color: C.green }}>● writing</span> : null}
              </div>
              <div style={{ flex: 1, overflow: 'hidden', position: 'relative', padding: '14px 0', fontSize: 16.5, lineHeight: '28px' }}>
                <div style={{ position: 'absolute', left: 0, right: 0, bottom: 14 }}>
                  {Array.from({ length: Math.min(codeShown, 24) }, (_, k) => {
                    const idx = codeShown - Math.min(codeShown, 24) + k;
                    const line = CODE[idx % CODE.length];
                    const isNew = k === Math.min(codeShown, 24) - 1;
                    return (
                      <div key={idx} style={{ whiteSpace: 'pre', padding: '0 18px', background: isNew ? 'rgba(123,123,255,.12)' : 'transparent' }}>
                        <span style={{ color: C.text3, display: 'inline-block', width: 44 }}>{idx + 1}</span>
                        {paint(line)}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            {/* agent */}
            <div style={{ flex: 1, padding: '22px 26px', fontSize: 17.5, lineHeight: '30px', color: C.text2, position: 'relative' }}>
              <div style={{ fontSize: 13, letterSpacing: 2, color: C.text3, marginBottom: 14 }}>AGENT</div>
              <div style={{ color: C.text }}>
                <span style={{ color: '#9DB4FF' }}>›</span> {PROMPT.slice(0, typed)}
                {typed < PROMPT.length ? <span style={{ display: 'inline-block', width: 10, height: 21, marginLeft: 2, verticalAlign: -3, background: caret ? C.text : 'transparent' }} /> : null}
              </div>
              <div style={{ marginTop: 16 }}>
                {FILES.slice(0, nFiles)
                  .slice(-9)
                  .map(([d, n], k, arr) => {
                    const i = nFiles - arr.length + k;
                    const p = prog(f, workStart + i * per, 8);
                    return (
                      <div key={n} style={{ opacity: p }}>
                        <span style={{ color: i === active ? '#9DB4FF' : C.text3 }}>{i === active ? '◆' : '✓'}</span> {i === active ? 'Writing' : 'Wrote'} {d}/{n}
                      </div>
                    );
                  })}
                {tests > 0 ? (
                  <div style={{ color: C.green }}>✓ pytest · {tests} passed</div>
                ) : null}
              </div>
            </div>
          </div>
          {/* status bar */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 38,
              display: 'flex',
              alignItems: 'center',
              gap: 28,
              padding: '0 20px',
              borderTop: `1px solid ${C.line}`,
              background: 'rgba(255,255,255,.03)',
              fontFamily: F.mono,
              fontSize: 15,
              color: C.text3,
            }}
          >
            <span>{nFiles} files</span>
            <span style={{ color: C.green, fontVariantNumeric: 'tabular-nums' }}>+{linesDone.toLocaleString('en-US')} lines</span>
            <span>{tests} tests passing</span>
            <span style={{ marginLeft: 'auto' }}>main ✦ python 3.12</span>
          </div>
        </Window>
      </div>
    </AbsoluteFill>
  );
};
