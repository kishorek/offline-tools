import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";

export type SampledFrame = {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  timestamp: number;
};

/** One way to pull frames from a still or a video so the scanners can share a loop. */
export type FrameSource = {
  kind: "video" | "image";
  width: number;
  height: number;
  framesAt(timestamps: number[], width: number): AsyncIterable<SampledFrame | null>;
  dispose(): void;
};

export function imageSource(canvas: HTMLCanvasElement): FrameSource {
  return {
    kind: "image",
    width: canvas.width,
    height: canvas.height,
    async *framesAt(timestamps, width) {
      const out = document.createElement("canvas");
      const scale = width / Math.max(1, canvas.width);
      out.width = Math.max(1, Math.round(canvas.width * scale));
      out.height = Math.max(1, Math.round(canvas.height * scale));
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("Could not read that image.");
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(canvas, 0, 0, out.width, out.height);
      for (const timestamp of timestamps) yield { timestamp, canvas: out };
    },
    dispose() {},
  };
}

export async function openVideoSource(file: File): Promise<FrameSource> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("That file has no video track.");
    if (!(await track.canDecode())) throw new Error("This browser cannot decode that video.");
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    return {
      kind: "video",
      width,
      height,
      framesAt(timestamps, sampleWidth) {
        const sink = new CanvasSink(track, { width: sampleWidth, fit: "contain" });
        return sink.canvasesAtTimestamps(timestamps);
      },
      dispose() {
        input.dispose();
      },
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}
