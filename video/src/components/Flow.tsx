import { useLayoutEffect, useRef } from 'react';
import { useCurrentFrame } from 'remotion';

// A flowing spectral-light background in the style of grainy prism gradients:
// domain-warped noise sharpened into silk-like ribbons, sampled three times with a small offset
// so the colours split the way light does through glass. Optional ribbed-glass refraction (uRib)
// and hourglass light streaks (uBurst). Everything derives from the frame, so renders are repeatable.

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uRib;
uniform float uBurst;
uniform vec2 uFocus;
uniform float uGain;
uniform float uSpread;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}
// orange → pink → electric blue → teal → back
vec3 spectral(float x) {
  x = fract(x) * 4.0;
  vec3 a = vec3(1.0, 0.42, 0.12);
  vec3 b = vec3(0.98, 0.25, 0.55);
  vec3 c = vec3(0.25, 0.38, 1.0);
  vec3 d = vec3(0.15, 0.85, 0.8);
  if (x < 1.0) return mix(a, b, smoothstep(0.0, 1.0, x));
  if (x < 2.0) return mix(b, c, smoothstep(0.0, 1.0, x - 1.0));
  if (x < 3.0) return mix(c, d, smoothstep(0.0, 1.0, x - 2.0));
  return mix(d, a, smoothstep(0.0, 1.0, x - 3.0));
}

uniform float uAngle;
uniform float uPulse;
uniform float uSpark;

// one flowing ribbon of light; R, G and B sit slightly apart across it, like light through glass
vec3 ribbon(vec2 p, float t, float ph, float freq, float amp, float width, float hueOff, float disp) {
  vec2 q = p;
  q += 0.20 * vec2(sin(q.y * 2.1 + t * 0.33 + ph), sin(q.x * 1.6 - t * 0.29 + ph * 1.3));
  q += 0.07 * vec2(sin(q.y * 4.7 - t * 0.47), sin(q.x * 3.8 + t * 0.41 + ph));
  float c = amp * sin(q.x * freq + t * 0.21 + ph) + 0.11 * sin(q.x * freq * 2.3 - t * 0.33 + ph * 2.0);
  float v = q.y - c;
  vec3 vv = vec3(v + disp, v, v - disp);
  vec3 I = exp(-vv * vv / (width * width));
  vec3 haze = exp(-vv * vv / (width * width * 9.0)) * 0.22;
  float sheen = 0.6 + 0.4 * sin(q.x * 13.0 + v * 34.0 - t * 1.1 + ph);
  vec3 hue = spectral(q.x * 0.2 + hueOff + t * 0.018);
  return (I * sheen + haze) * hue + vec3(pow(I.g, 7.0)) * 0.75;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime;

  // ribbed glass: thin vertical flutes bend the image sideways
  p.x += uRib * (sin(p.x * 150.0) * 0.010 + sin(p.x * 21.0 + t * 2.0) * 0.025);

  vec2 d = p - uFocus;
  float fall = exp(-dot(d, d) * uSpread);
  float ca = cos(uAngle), sa = sin(uAngle);
  vec2 r = mat2(ca, sa, -sa, ca) * d;
  float disp = 0.016 + uRib * 0.04;
  vec3 col = ribbon(r, t, 0.0, 1.5, 0.22, 0.085, 0.0, disp);
  col += ribbon(r + vec2(0.0, 0.12), t, 2.1, 1.1, 0.30, 0.15, 0.33, disp * 1.4) * 0.55;
  col += ribbon(r - vec2(0.0, 0.10), t, 4.2, 2.0, 0.18, 0.045, 0.62, disp * 0.8) * 0.8;
  col *= fall * uGain * (1.0 + uPulse * 0.45);

  // drifting sparkles in two depths, catching the light in spectral colours
  for (int k = 0; k < 2; k++) {
    float sc = k == 0 ? 14.0 : 26.0;
    vec2 g = p * sc + vec2(t * (k == 0 ? 0.25 : 0.4), t * (k == 0 ? 0.55 : 0.9));
    vec2 id = floor(g);
    vec2 fp = fract(g) - 0.5;
    float h = hash(id + float(k) * 17.0);
    vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5;
    float dd = length(fp - o * 0.7);
    float tw = 0.5 + 0.5 * sin(t * 4.0 + h * 40.0);
    float on = step(0.82, h) * smoothstep(k == 0 ? 0.07 : 0.045, 0.0, dd) * tw;
    col += on * mix(spectral(h * 3.0), vec3(1.0), 0.55) * uSpark * (k == 0 ? 0.9 : 0.5) * (0.35 + fall);
  }

  // hourglass light streaks
  if (uBurst > 0.001) {
    float w = 0.10 + p.y * p.y * 1.6;
    float xs = p.x / w;
    float s = noise(vec2(xs * 34.0, p.y * 1.2 - t * 3.0));
    s = pow(s, 7.0) * exp(-abs(xs) * 1.6);
    float s2 = pow(noise(vec2(xs * 90.0 + 3.0, p.y * 0.8 + t * 2.0)), 10.0) * exp(-abs(xs) * 2.5);
    vec3 sc = mix(spectral(xs * 0.25 + 0.05), vec3(1.0), 0.45);
    col += (s * 3.5 + s2 * 2.5) * sc * uBurst;
    col += vec3(1.0, 0.85, 0.7) * exp(-abs(xs) * 6.0) * 0.35 * uBurst;
  }

  col = 1.0 - exp(-col * 1.35);
  col += vec3(0.012, 0.011, 0.016);
  col += (hash(gl_FragCoord.xy + fract(t * 7.0) * 100.0) - 0.5) * 0.045;
  gl_FragColor = vec4(col, 1.0);
}`;

const VERT = `attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

export type FlowState = { focus: [number, number]; gain: number; spread: number; rib: number; burst: number; angle?: number; time?: number; pulse?: number; spark?: number };

export const Flow: React.FC<FlowState & { width?: number; height?: number }> = ({ focus, gain, spread, rib, burst, angle = 0, time, pulse = 0, spark = 0.6, width = 1920, height = 1080 }) => {
  const f = useCurrentFrame();
  const ref = useRef<HTMLCanvasElement>(null);
  const gl = useRef<{ g: WebGLRenderingContext; u: Record<string, WebGLUniformLocation | null> } | null>(null);

  useLayoutEffect(() => {
    const canvas = ref.current!;
    if (!gl.current) {
      const g = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false })!;
      const sh = (type: number, src: string) => {
        const s = g.createShader(type)!;
        g.shaderSource(s, src);
        g.compileShader(s);
        if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) || 'shader');
        return s;
      };
      const prog = g.createProgram()!;
      g.attachShader(prog, sh(g.VERTEX_SHADER, VERT));
      g.attachShader(prog, sh(g.FRAGMENT_SHADER, FRAG));
      g.linkProgram(prog);
      g.useProgram(prog);
      const buf = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
      const loc = g.getAttribLocation(prog, 'a');
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
      const u: Record<string, WebGLUniformLocation | null> = {};
      for (const n of ['uRes', 'uTime', 'uRib', 'uBurst', 'uFocus', 'uGain', 'uSpread', 'uAngle', 'uPulse', 'uSpark']) u[n] = g.getUniformLocation(prog, n);
      gl.current = { g, u };
    }
    const { g, u } = gl.current;
    g.viewport(0, 0, width, height);
    g.uniform2f(u.uRes, width, height);
    g.uniform1f(u.uTime, time ?? f / 60);
    g.uniform1f(u.uRib, rib);
    g.uniform1f(u.uBurst, burst);
    g.uniform2f(u.uFocus, focus[0], focus[1]);
    g.uniform1f(u.uGain, gain);
    g.uniform1f(u.uSpread, spread);
    g.uniform1f(u.uAngle, angle);
    g.uniform1f(u.uPulse, pulse);
    g.uniform1f(u.uSpark, spark);
    g.drawArrays(g.TRIANGLES, 0, 3);
  }, [f, focus[0], focus[1], gain, spread, rib, burst, angle, time, pulse, spark, width, height]);

  return <canvas ref={ref} width={width} height={height} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />;
};
