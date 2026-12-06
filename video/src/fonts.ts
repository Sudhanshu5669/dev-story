import { continueRender, delayRender, staticFile } from 'remotion';

// The same fonts as the devstory board (see ui/vendor/LICENSES.md).
const FONTS: [string, string][] = [
  ['Inter', 'inter.woff2'],
  ['Bodoni Moda', 'bodoni-moda.woff2'],
  ['Geist Mono', 'geist-mono.woff2'],
];

if (typeof document !== 'undefined') {
  const handle = delayRender('fonts');
  Promise.all(
    FONTS.map(([family, file]) =>
      new FontFace(family, `url(${staticFile(`fonts/${file}`)}) format("woff2")`, { weight: '100 900' })
        .load()
        .then((f) => (document.fonts as unknown as Set<FontFace>).add(f)),
    ),
  ).then(() => continueRender(handle));
}
