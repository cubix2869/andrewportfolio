# Andrew Song

Andrew Song's personal portfolio.

## What's interactive

Pretty much everything. A few things to try:

- Turn the Rubik's cube on the first screen, or let me solve it. Scroll in and it opens up to show the core.
- Play me at chess. You're White.
- Play the piano, or a rally of badminton against me.
- Grab the medals in the awards hall and knock them together.
- Spin the experience drum.
- There are a few secrets hidden around too.

## Stack

Next.js 15 (App Router), React 19, TypeScript, Three.js, React Three Fiber 9, Drei 10, Zustand 5, chess.js, Stockfish 10 (asm.js, GPL-3.0, in `public/engine/`), Web Audio API, custom GLSL. No paid services, no API keys, no external runtime assets: every model is procedural.

## Develop

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # cube and chess tests
npm run typecheck
npm run lint
npm run build
```

## Deploy

**Vercel:** import the repository; no configuration needed. Set `NEXT_PUBLIC_SITE_URL` to the final domain so Open Graph, sitemap and robots use it.

**Any static host:** `STATIC_EXPORT=1 npm run build` writes a fully static site to `out/`.

## Editing content

All copy lives in `lib/content.ts`: name, hero and about text, projects, experience, links. Rules:

- Only add facts that are confirmed. Never add stats, dates or ratings that aren't verified.
- Empty `links` (email, GitHub, résumé, project links) are simply not rendered, so leave them blank until real.

To add a résumé, put the PDF in `public/resume/` and set `person.links.resume` to its path.

## Licences

Stockfish is free software under the GNU GPL v3. The unmodified engine build is served from `public/engine/` with its licence notice; source is at https://github.com/nmrugg/stockfish.js.

## Credits

- Piano samples: [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm, CC BY 3.0, via the `@audio-samples/piano-mp3-velocity8` package (MIT). Files in `public/piano/`.
- Self-playing piece openings (`lib/pieceData.ts`): MIDI from the [Mutopia Project](https://www.mutopiaproject.org/). Chopin Ballade No. 1 (Klindworth edition) is CC BY-SA 4.0; the others used are public domain.
- "Listening to" uses Spotify's public 30-second previews and album art for songs in Andrew's playlists (`lib/playlist.ts`).
