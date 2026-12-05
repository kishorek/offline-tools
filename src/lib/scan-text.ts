import * as Tesseract from "tesseract.js";
import type { FrameSource } from "./frames";
import { clamp, regionRectAt, uid } from "./motion";
import type { BlurRegion, Rect, TextScanProgress, TextScanSettings } from "./scan-types";

let workerPromise: Promise<Tesseract.Worker> | null = null;

async function getWorker(): Promise<Tesseract.Worker> {
  if (!workerPromise) {
    const base = import.meta.env.BASE_URL || '/';
    workerPromise = Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
      workerPath: `${base}tesseract/worker.min.js`,
      corePath: `${base}tesseract/tesseract-core-simd-lstm.wasm.js`,
      langPath: `${base}tesseract`,
      gzip: true,
      workerBlobURL: false,
    })
      .then(async (worker) => {
        await worker.setParameters({
          tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT,
          preserve_interword_spaces: '1',
          user_defined_dpi: '96',
        });
        return worker;
      })
      .catch((err) => {
        workerPromise = null;
        throw err;
      });
  }
  return workerPromise;
}

function areasSorted(regions: BlurRegion[]): BlurRegion[] {
  return [...regions].sort((a, b) => b.end - b.start - (a.end - a.start));
}

export interface TextScanResult {
  regions: BlurRegion[];
  linesFound: number;
  framesScanned: number;
}

interface TextPoint {
  t: number;
  rect: Rect;
  score: number;
  text: string;
}

function expandSmall(rect: Rect): Rect {
  const padX = Math.max(0.004, rect.w * 0.04);
  const padY = Math.max(0.008, rect.h * 0.12);
  const x = clamp(rect.x - padX, 0, 0.98);
  const y = clamp(rect.y - padY, 0, 0.98);
  return {
    x,
    y,
    w: clamp(rect.w + padX * 2, 0.01, 1 - x),
    h: clamp(rect.h + padY * 2, 0.01, 1 - y),
  };
}

/** Center-distance based matching — OCR boxes jitter between frames. */
function sameLine(a: Rect, b: Rect): number {
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2;
  const bcy = b.y + b.h / 2;
  const dist = Math.hypot(acx - bcx, acy - bcy);
  const scale = Math.max(a.w, a.h, b.w, b.h, 0.03);
  if (dist / scale > 0.55) return 0;
  const overlapY =
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const minH = Math.max(0.001, Math.min(a.h, b.h));
  const vertical = overlapY / minH;
  if (vertical < 0.35) return 0;
  return 1 - dist / scale;
}

export async function scanText(
  source: FrameSource,
  start: number,
  end: number,
  settings: TextScanSettings,
  onProgress: (progress: TextScanProgress) => void,
  shouldCancel: () => boolean,
): Promise<TextScanResult> {
  onProgress({
    phase: 'model',
    progress: 0.02,
    message: 'Loading OCR engine…',
    framesScanned: 0,
    linesFound: 0,
  });

  let worker: Tesseract.Worker;
  try {
    worker = await getWorker();
  } catch (err) {
    console.error(err);
    throw new Error(
      'Could not load the local OCR engine. Check that /tesseract assets are available.',
    );
  }
  if (shouldCancel()) throw new Error('cancelled');

  const sampleRate = clamp(settings.sampleRate, 0.25, 3);
  const step = 1 / sampleRate;
  const timestamps: number[] = [];
  for (let t = start; t < end - 0.01; t += step) timestamps.push(t);
  if (timestamps.length === 0) timestamps.push(start);

  // OCR accuracy drops sharply for small text, so scan at (near) native size.
  // Capping too low (e.g. 1280) makes 4K/1080p labels unreadable and they get
  // silently dropped. 2560 keeps 4K text legible without a huge cost.
  const sink = source.framesAt(
    timestamps,
    Math.max(640, Math.min(2560, source.width)),
  );

  const tracks: { points: TextPoint[] }[] = [];
  let framesScanned = 0;
  let linesFound = 0;

  try {
    for await (const wrapped of sink) {
      if (shouldCancel()) throw new Error('cancelled');
      if (!wrapped) {
        framesScanned++;
        continue;
      }
      const canvas = wrapped.canvas;
      const width = canvas.width;
      const height = canvas.height;

      let lines: { rect: Rect; text: string; score: number }[] = [];
      try {
        const page = await worker.recognize(canvas, {}, { text: true, blocks: true });
        const allLines =
          page.data.blocks?.flatMap((block) => block.paragraphs?.flatMap((p) => p.lines) ?? []) ??
          [];
        lines = allLines
          .filter((line) => {
            const text = line.text.trim();
            const plain = text.replace(/\s+/g, '');
            if (plain.length < 2) return false;
            if ((line.confidence ?? 0) < settings.minConfidence) return false;
            const b = line.bbox;
            if (!b) return false;
            const h = (b.y1 - b.y0) / height;
            const w = (b.x1 - b.x0) / width;
            return h > 0.008 && w > 0.01;
          })
          .map((line) => {
            const b = line.bbox;
            return {
              rect: {
                x: clamp(b.x0 / width, 0, 1),
                y: clamp(b.y0 / height, 0, 1),
                w: clamp((b.x1 - b.x0) / width, 0.01, 1),
                h: clamp((b.y1 - b.y0) / height, 0.01, 1),
              },
              text: line.text.trim().replace(/\s+/g, ' '),
              score: (line.confidence ?? 0) / 100,
            };
          })
          .filter((line) => line.rect.x + line.rect.w <= 1.02 && line.rect.y + line.rect.h <= 1.02);
      } catch (err) {
        console.warn('OCR frame failed', err);
      }

      linesFound += lines.length;
      framesScanned++;

      for (const line of lines) {
        let best: { points: TextPoint[] } | null = null;
        let bestScore = 0.2;
        for (const track of tracks) {
          const last = track.points[track.points.length - 1];
          if (!last) continue;
          if (wrapped.timestamp - last.t > step * 2.5) continue;
          const score = sameLine(last.rect, line.rect);
          if (score > bestScore) {
            bestScore = score;
            best = track;
          }
        }
        if (!best) {
          best = { points: [] };
          tracks.push(best);
        }
        best.points.push({
          t: wrapped.timestamp,
          rect: expandSmall(line.rect),
          score: line.score,
          text: line.text,
        });
      }

      onProgress({
        phase: 'scanning',
        progress: 0.04 + 0.82 * ((framesScanned + 1) / timestamps.length),
        message: `Reading text… ${linesFound} line${linesFound === 1 ? '' : 's'} found`,
        framesScanned,
        linesFound,
      });
    }
  } catch (err) {
    if ((err as Error).message === 'cancelled') throw err;
    console.error(err);
    throw new Error('Text detection failed while scanning this clip.');
  }

  onProgress({
    phase: 'building',
    progress: 0.91,
    message: 'Building text blur tracks…',
    framesScanned,
    linesFound,
  });

  const minPoints = Math.max(2, Math.round(sampleRate * 0.8));
  const minDuration = 0.25;
  const regions: BlurRegion[] = [];

  for (const track of tracks) {
    if (track.points.length < minPoints) continue;
    const first = track.points[0];
    const last = track.points[track.points.length - 1];
    if (last.t - first.t < minDuration) continue;

    const half = Math.min(step * 0.75, 0.75);
    const regionStart = clamp(first.t - half, start, end);
    const regionEnd = clamp(last.t + half, start, end);
    if (regionEnd - regionStart < minDuration) continue;

    let prev: Rect | null = null;
    const keyframes = track.points.map((point) => {
      const rect = prev
        ? {
            x: prev.x + (point.rect.x - prev.x) * 0.65,
            y: prev.y + (point.rect.y - prev.y) * 0.65,
            w: prev.w + (point.rect.w - prev.w) * 0.65,
            h: prev.h + (point.rect.h - prev.h) * 0.65,
          }
        : point.rect;
      prev = rect;
      return { t: point.t, rect };
    });

    const label = first.text.slice(0, 18) || 'Text';
    regions.push({
      id: uid('text'),
      name: label,
      start: regionStart,
      end: regionEnd,
      effect: 'pixelate',
      strength: 50,
      shape: 'rect',
      keyframes,
      source: 'text',
    });
  }

  // OCR can report the same words twice (e.g. a misread fragment inside a line).
  // Keep the longer track and drop regions contained inside another at the same time.
  const contained = (a: BlurRegion, b: BlurRegion): boolean => {
    const t = (Math.max(a.start, b.start) + Math.min(a.end, b.end)) / 2;
    const ra = regionRectAt(a, t);
    const rb = regionRectAt(b, t);
    const x1 = Math.max(ra.x, rb.x);
    const y1 = Math.max(ra.y, rb.y);
    const x2 = Math.min(ra.x + ra.w, rb.x + rb.w);
    const y2 = Math.min(ra.y + ra.h, rb.y + rb.h);
    if (x2 <= x1 || y2 <= y1) return false;
    const inter = (x2 - x1) * (y2 - y1);
    const smaller = Math.min(ra.w * ra.h, rb.w * rb.h);
    return smaller > 0 && inter / smaller > 0.7;
  };

  const kept: BlurRegion[] = [];
  for (const region of areasSorted(regions)) {
    let duplicate = false;
    for (const other of kept) {
      const overlap = Math.min(region.end, other.end) - Math.max(region.start, other.start);
      if (overlap > 0.05 && contained(region, other)) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) kept.push(region);
  }

  const limited = kept.sort((a, b) => a.start - b.start).slice(0, 60);

  onProgress({
    phase: 'done',
    progress: 1,
    message: limited.length
      ? `${limited.length} text region${limited.length === 1 ? '' : 's'} added`
      : 'No readable text found',
    framesScanned,
    linesFound,
  });

  return { regions: limited, linesFound, framesScanned };
}
