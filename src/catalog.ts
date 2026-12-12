export type CategoryId = "image" | "video" | "audio";

export type Tool = {
  id: string;
  category: CategoryId;
  name: string;
  /** One sentence on the catalog row and the tool page. */
  summary: string;
  /** Short engine label on the catalog row. */
  engine: string;
  /** What leaves the machine, and what does not. */
  privacy: string;
  /** Path under the site base, with a trailing slash. */
  href: string;
};

export type Category = {
  id: CategoryId;
  label: string;
  lede: string;
};

export const categories: Category[] = [
  {
    id: "image",
    label: "Image",
    lede: "Resize, cut out, enlarge, or trace a still.",
  },
  {
    id: "video",
    label: "Video",
    lede: "Cut a clip down, or blur part of it.",
  },
  {
    id: "audio",
    label: "Audio",
    lede: "Transcribe speech, or quiet a noisy take.",
  },
];

export const tools: Tool[] = [
  {
    id: "image-lab",
    category: "image",
    name: "Image lab",
    summary: "Resize, crop, rotate, adjust, and save JPEG, WebP, PNG, or AVIF. The new file drops camera and location metadata.",
    engine: "Browser encoders",
    privacy: "The picture stays in this tab. Saving a new file drops embedded metadata such as camera and location tags.",
    href: "image/lab/",
  },
  {
    id: "collage",
    category: "image",
    name: "Collage",
    summary: "Arrange photos into grid and asymmetric layouts, add borders, text, and stickers, then save.",
    engine: "Browser canvas",
    privacy:
      "The photos stay in this tab. Layout, text, stickers, and export are drawn on a canvas here. Nothing is uploaded.",
    href: "image/collage/",
  },
  {
    id: "cutout",
    category: "image",
    name: "Cutout",
    summary: "Remove the background from a portrait. MODNet runs here after a one-time download.",
    engine: "MODNet",
    privacy:
      "The photo stays in this tab. The first run downloads the MODNet weights from Hugging Face into this browser's cache. It is tuned for people, so objects and busy scenes are less reliable.",
    href: "image/cutout/",
  },
  {
    id: "upscale",
    category: "image",
    name: "Upscale",
    summary: "Double the resolution with Swin2SR. Large photos are reduced first so the tab can finish.",
    engine: "Swin2SR 2×",
    privacy:
      "The picture stays in this tab. The first run downloads the Swin2SR weights from Hugging Face into this browser's cache. Input is limited to 512 pixels on the long edge, then doubled.",
    href: "image/upscale/",
  },
  {
    id: "trace",
    category: "image",
    name: "Trace",
    summary: "Turn flat artwork or a logo into SVG paths.",
    engine: "VTracer",
    privacy: "The picture stays in this tab. Tracing runs in a worker on this machine.",
    href: "image/trace/",
  },
  {
    id: "clip-desk",
    category: "video",
    name: "Clip desk",
    summary: "Trim, scale, rotate, set loudness and fades, and strip tags, then save an MP4.",
    engine: "WebCodecs",
    privacy:
      "The video stays in this tab. Export uses this browser's codecs. Very long files can run the tab out of memory.",
    href: "video/clip/",
  },
  {
    id: "redact",
    category: "video",
    name: "Redact",
    summary: "Blur or pixelate by hand, or auto-blur faces and text, then crop and export.",
    engine: "MediaPipe, RetinaFace, Tesseract",
    privacy:
      "The file stays in this tab. Face, text, and tracking models ship with this site and run here. Nothing is uploaded.",
    href: "video/redact/",
  },
  {
    id: "transcribe",
    category: "audio",
    name: "Transcribe",
    summary: "English speech to text and an SRT file. Whisper tiny runs here after a one-time download.",
    engine: "Whisper tiny, English",
    privacy:
      "The recording stays in this tab. The first run downloads the Whisper tiny English weights from Hugging Face into this browser's cache. This model is built for English.",
    href: "audio/transcribe/",
  },
  {
    id: "denoise",
    category: "audio",
    name: "Denoise",
    summary: "Reduce steady hiss and hum, then save a WAV.",
    engine: "RNNoise",
    privacy: "The recording stays in this tab. Noise reduction runs in WebAssembly on this machine. The download is a WAV.",
    href: "audio/denoise/",
  },
];

export function getTool(id: string): Tool {
  const tool = tools.find((entry) => entry.id === id);
  if (!tool) throw new Error(`Unknown tool: ${id}`);
  return tool;
}

export function toolsIn(category: CategoryId): Tool[] {
  return tools.filter((tool) => tool.category === category);
}
