# Offline Tools

Media utilities that run in the browser, hosted on GitHub Pages. A file you open is processed in the tab. It is not uploaded.

The catalog is grouped into Image, Video, and Audio so more tools can be added later.

| Group | Tool | What it does |
| --- | --- | --- |
| Image | Image lab | Resize, crop, rotate, adjust, filter, watermark, and re-encode JPEG, WebP, PNG, or AVIF. The new file drops embedded metadata. |
| Image | Collage | Arrange photos into grid and asymmetric layouts, add borders, text, and stickers, then save. |
| Image | Cutout | Portrait background removal with MODNet. |
| Image | Upscale | 2× super-resolution with Swin2SR. Long edge is capped at 512 px before the model. |
| Image | Trace | Raster to SVG with VTracer. |
| Video | Clip desk | Trim, scale, rotate, loudness, fades, and strip tags to MP4. Needs WebCodecs. |
| Video | Redact | Blur or pixelate by hand, auto-blur faces and text, track a box, and crop the frame. Models run in this tab. |
| Audio | Transcribe | English speech to text and SRT with Whisper tiny. |
| Audio | Denoise | Steady noise reduction with RNNoise. Download is a WAV. |

Cutout, Upscale, and Transcribe download their weights from Hugging Face on first use and keep them in the browser cache. Inference stays on the machine. GitHub Pages cannot set the headers multithreaded WebAssembly needs, so those models run single-threaded.

## Develop

```bash
npm install
npm test
npm run dev
```

The dev server uses the same `/offline-tools/` base path as GitHub Pages. Open `http://127.0.0.1:5173/offline-tools/`.

## Add a tool

1. Add an entry to `src/catalog.ts` under Image, Video, or Audio.
2. Add `src/tools/<id>.ts` with a `mount` function, and `src/entries/<id>.ts`.
3. Add `<category>/<slug>/index.html` that loads that entry.
4. Register the HTML file in `vite.config.ts`.

## Engines

This site's own code is MIT. The tools bundle other people's work:

- [Mediabunny](https://mediabunny.dev) (MPL-2.0) for video.
- [Transformers.js](https://huggingface.co/docs/transformers.js) (Apache-2.0) for MODNet, Swin2SR, and Whisper.
- [VTracer](https://github.com/visioncortex/vtracer) via `vtracer-browser` (MIT).
- [RNNoise](https://github.com/xiph/rnnoise) via `@shiguredo/rnnoise-wasm` (Apache-2.0).
- Newsreader, Public Sans, and IBM Plex Mono from Fontsource (OFL).
