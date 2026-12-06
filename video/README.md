# devstory launch video

A 58-second launch video made with [Remotion](https://www.remotion.dev): the board, map and story views
rebuilt as animated scenes in the devstory palette, cut to the beat of the soundtrack.

## Soundtrack

"MANIA - Time Of Our Lives" (instrumental) from NoCopyrightSounds. It isn't in the repo because the NCS
terms don't allow re-hosting it. Download it from https://ncs.io/TOUL (Download → Instrumental) and save it as
`public/toul-instrumental.mp3`. Without it the video renders silent.

When posting the video, put this credit in the description:

```
Song: MANIA - Time Of Our Lives [NCS Release]
Music provided by NoCopyrightSounds
Free Download/Stream: https://ncs.io/toul
```

NCS allows its music in creators' own videos on YouTube and similar sites. Post the video there and link to it,
rather than uploading the file to GitHub. Paid ads need a licence from NCS.

## Commands

```bash
npm install
npm run studio                       # preview and scrub in the browser
npm run render                       # out/devstory-launch.mp4, 1920x1080, 60 fps
node analyze.mjs public/toul-instrumental.mp3   # find the beat grid and the drop; prints AUDIO_START
node sheet.mjs 2.5 9.5 19 31         # contact sheet of stills at those bars → out/sheet.png
```

## How it's put together

- `src/timing.ts`: 174 BPM, scene lengths in bars, and `AUDIO_START` (where in the track the video starts).
  The final drop lands on the logo reveal at bar 8, and the song ends on the end card.
- `src/scenes/`: one file per scene: hook, question, logo, research, levels, board, map, story, agents, end.
- `src/components/`: the backdrop (glow, grain, vignette), the cross-transition, the build orb, section labels.
