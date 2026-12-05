import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import mjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import Retinaface from "retinaface";
import type { FrameSource } from "./frames";
import { clamp, uid } from "./motion";
import type {
  BlurRegion,
  FaceDetectorEngine,
  FaceScanProgress,
  FaceScanSettings,
  Rect,
} from "./scan-types";

let detectorPromise: Promise<FaceDetector> | null = null;
let retinafacePromise: Promise<Retinaface> | null = null;
let timestampBase = 0;
const RETINAFACE_SIZE = 640;
const TILE_TARGET = 320;
const TILE_OVERLAP = 0.2;
const MAX_TILES_PER_AXIS = 6;
let letterboxCanvas: HTMLCanvasElement | null = null;

function assetBase(): string {
  return import.meta.env.BASE_URL || '/';
}

async function createDetector(): Promise<FaceDetector> {
  const base = assetBase();
  const fileset = await FilesetResolver.forVisionTasks(`${base}wasm`);
  const options = {
    baseOptions: {
      modelAssetPath: `${base}models/blaze_face_full_range.tflite`,
      delegate: 'GPU' as const,
    },
    runningMode: 'VIDEO' as const,
    minDetectionConfidence: 0.3,
    minSuppressionThreshold: 0.3,
  };
  try {
    return await FaceDetector.createFromOptions(fileset, options);
  } catch (err) {
    console.warn('GPU face detector failed, falling back to CPU', err);
    return FaceDetector.createFromOptions(fileset, {
      ...options,
      baseOptions: { ...options.baseOptions, delegate: 'CPU' },
    });
  }
}

export function getFaceDetector(): Promise<FaceDetector> {
  if (!detectorPromise) {
    detectorPromise = createDetector().catch((err) => {
      detectorPromise = null;
      throw err;
    });
  }
  return detectorPromise;
}

async function createRetinafaceDetector(): Promise<Retinaface> {
  const base = assetBase();
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
  const session = await ort.InferenceSession.create(`${base}models/retinaface_mnet.25_v2.onnx`, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return new Retinaface(session, ort.Tensor, RETINAFACE_SIZE, RETINAFACE_SIZE);
}

export function getRetinafaceDetector(): Promise<Retinaface> {
  if (!retinafacePromise) {
    retinafacePromise = createRetinafaceDetector().catch((err) => {
      retinafacePromise = null;
      throw err;
    });
  }
  return retinafacePromise;
}

async function loadDetector(engine: FaceDetectorEngine): Promise<void> {
  if (engine === 'retinaface') {
    await getRetinafaceDetector();
  } else {
    await getFaceDetector();
  }
}

export async function warmUpFaceDetector(engine: FaceDetectorEngine = 'mediapipe'): Promise<boolean> {
  try {
    await loadDetector(engine);
    return true;
  } catch {
    return false;
  }
}

interface Point {
  t: number;
  rect: Rect;
  score: number;
}

interface Track {
  points: Point[];
}

interface Detection {
  rect: Rect;
  score: number;
}

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function detectWithMediaPipe(
  detector: FaceDetector,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  timestampMs: number,
  minConfidence: number,
): Detection[] {
  const width = canvas.width;
  const height = canvas.height;
  const result = detector.detectForVideo(canvas, timestampMs);
  return result.detections
    .filter((d) => d.boundingBox && (d.categories[0]?.score ?? 0) >= minConfidence)
    .map((d) => {
      const box = d.boundingBox!;
      return {
        rect: {
          x: clamp(box.originX / width, 0, 1),
          y: clamp(box.originY / height, 0, 1),
          w: clamp(box.width / width, 0.01, 1),
          h: clamp(box.height / height, 0.01, 1),
        },
        score: d.categories[0]?.score ?? 0,
      };
    });
}

function getLetterboxCanvas(): HTMLCanvasElement {
  if (!letterboxCanvas) {
    letterboxCanvas = document.createElement('canvas');
    letterboxCanvas.width = RETINAFACE_SIZE;
    letterboxCanvas.height = RETINAFACE_SIZE;
  }
  return letterboxCanvas;
}

async function detectRetinafaceRegion(
  detector: Retinaface,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  region: PixelRect,
  minConfidence: number,
): Promise<Detection[]> {
  const scale = Math.min(RETINAFACE_SIZE / region.w, RETINAFACE_SIZE / region.h);
  const drawWidth = Math.max(1, Math.round(region.w * scale));
  const drawHeight = Math.max(1, Math.round(region.h * scale));
  const letterbox = getLetterboxCanvas();
  const ctx = letterbox.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, RETINAFACE_SIZE, RETINAFACE_SIZE);
  ctx.drawImage(
    canvas,
    region.x,
    region.y,
    region.w,
    region.h,
    0,
    0,
    drawWidth,
    drawHeight,
  );
  const image = ctx.getImageData(0, 0, RETINAFACE_SIZE, RETINAFACE_SIZE);
  const faces = await detector.detect(image, scale, clamp(minConfidence, 0.05, 0.99), 0.4);

  return faces.map((face) => {
    const [x0, y0, x1, y1] = face.rect;
    const fullX = x0 + region.x;
    const fullY = y0 + region.y;
    return {
      rect: {
        x: clamp(fullX / canvas.width, 0, 1),
        y: clamp(fullY / canvas.height, 0, 1),
        w: clamp((x1 - x0) / canvas.width, 0.01, 1),
        h: clamp((y1 - y0) / canvas.height, 0.01, 1),
      },
      score: face.prob,
    };
  });
}

function planTiles(width: number, height: number): PixelRect[] {
  const cols = Math.min(MAX_TILES_PER_AXIS, Math.max(1, Math.round(width / TILE_TARGET)));
  const rows = Math.min(MAX_TILES_PER_AXIS, Math.max(1, Math.round(height / TILE_TARGET)));
  if (cols === 1 && rows === 1) return [];

  const tileW = width / (cols - TILE_OVERLAP * (cols - 1));
  const tileH = height / (rows - TILE_OVERLAP * (rows - 1));
  const strideX = tileW * (1 - TILE_OVERLAP);
  const strideY = tileH * (1 - TILE_OVERLAP);
  const tiles: PixelRect[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = Math.min(width - 1, Math.round(col * strideX));
      const y = Math.min(height - 1, Math.round(row * strideY));
      const w = Math.min(width - x, Math.round(tileW));
      const h = Math.min(height - y, Math.round(tileH));
      if (w >= 16 && h >= 16) tiles.push({ x, y, w, h });
    }
  }

  return tiles;
}

function contained(a: Rect, b: Rect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  return inter / Math.min(a.w * a.h, b.w * b.h);
}

function mergeDetections(detections: Detection[], threshold: number): Detection[] {
  const sorted = [...detections].sort((a, b) => b.score - a.score);
  const kept: Detection[] = [];
  for (const detection of sorted) {
    let overlaps = false;
    for (const other of kept) {
      if (iou(detection.rect, other.rect) > threshold || contained(detection.rect, other.rect) > 0.8) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) kept.push(detection);
  }
  return kept;
}

async function detectWithRetinaface(
  detector: Retinaface,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  minConfidence: number,
  smallFaces: boolean,
): Promise<Detection[]> {
  const proposals = await detectRetinafaceRegion(
    detector,
    canvas,
    { x: 0, y: 0, w: canvas.width, h: canvas.height },
    minConfidence,
  );
  if (!smallFaces) return proposals;

  for (const tile of planTiles(canvas.width, canvas.height)) {
    const found = await detectRetinafaceRegion(detector, canvas, tile, minConfidence);
    proposals.push(...found);
  }

  return mergeDetections(proposals, 0.4);
}

async function detectFaces(
  engine: FaceDetectorEngine,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  timestampMs: number,
  settings: FaceScanSettings,
): Promise<Detection[]> {
  if (engine === 'retinaface') {
    const detector = await getRetinafaceDetector();
    return detectWithRetinaface(
      detector,
      canvas,
      settings.minConfidence,
      settings.smallFaces === true,
    );
  }
  const detector = await getFaceDetector();
  return detectWithMediaPipe(detector, canvas, timestampMs, settings.minConfidence);
}

function iou(a: Rect, b: Rect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union <= 0 ? 0 : inter / union;
}

function expand(rect: Rect, padding: number): Rect {
  const px = rect.w * padding;
  const py = rect.h * padding * 0.8;
  const x = clamp(rect.x - px, 0, 0.98);
  const y = clamp(rect.y - py, 0, 0.98);
  return {
    x,
    y,
    w: clamp(rect.w + px * 2, 0.02, 1 - x),
    h: clamp(rect.h + py * 2, 0.02, 1 - y),
  };
}

function exceedsFaceLimit(
  segments: Track[],
  limit: number,
  padStart: number,
  padEnd: number,
): boolean {
  const events: { t: number; delta: number }[] = [];
  for (const segment of segments) {
    const first = segment.points[0];
    const last = segment.points[segment.points.length - 1];
    if (!first || !last) continue;
    events.push({ t: first.t - padStart, delta: 1 });
    events.push({ t: last.t + padEnd, delta: -1 });
  }
  events.sort((a, b) => a.t - b.t || a.delta - b.delta);

  let active = 0;
  for (const event of events) {
    active += event.delta;
    if (active > limit) return true;
  }
  return false;
}

export interface FaceScanResult {
  regions: BlurRegion[];
  facesFound: number;
  framesScanned: number;
}

export async function scanFaces(
  source: FrameSource,
  start: number,
  end: number,
  settings: FaceScanSettings,
  onProgress: (progress: FaceScanProgress) => void,
  shouldCancel: () => boolean,
): Promise<FaceScanResult> {
  const engine = settings.engine ?? 'mediapipe';
  const engineLabel = engine === 'retinaface' ? 'RetinaFace' : 'MediaPipe';
  const scanLabel =
    engine === 'retinaface' && settings.smallFaces ? `${engineLabel} · small faces` : engineLabel;

  onProgress({
    phase: 'model',
    progress: 0.02,
    message: `Loading on-device ${engineLabel} face model…`,
    framesScanned: 0,
    facesFound: 0,
  });
  try {
    await loadDetector(engine);
  } catch (err) {
    console.warn(`Could not load the ${engineLabel} face model`, err);
    throw new Error(`Could not load the ${engineLabel} face model in this browser.`);
  }
  if (shouldCancel()) throw new Error('cancelled');

  const sampleRate = clamp(settings.sampleRate, 1, 12);
  const span = Math.max(0.2, end - start);
  const timestamps: number[] = [];
  for (let t = start; t < end - 0.015; t += 1 / sampleRate) timestamps.push(t);
  if (timestamps.length === 0) timestamps.push(start);

  const sink = source.framesAt(timestamps, 640);

  const tracks: Track[] = [];
  let framesScanned = 0;
  let facesFound = 0;
  timestampBase += Math.ceil((span + 30) * 1000);

  onProgress({
    phase: 'scanning',
    progress: 0.05,
    message: `Scanning for faces with ${scanLabel}…`,
    framesScanned: 0,
    facesFound: 0,
  });

  try {
    for await (const wrapped of sink) {
      if (shouldCancel()) throw new Error('cancelled');
      if (!wrapped) {
        framesScanned++;
        continue;
      }
      const canvas = wrapped.canvas;
      const timestampMs = timestampBase + wrapped.timestamp * 1000;
      let detections: Detection[] = [];
      try {
        detections = await detectFaces(engine, canvas, timestampMs, settings);
      } catch (err) {
        console.warn('Face detection frame failed', err);
      }

      facesFound += detections.length;
      framesScanned++;

      for (const detection of detections) {
        let bestTrack: Track | null = null;
        let bestIoU = 0.2;
        for (const track of tracks) {
          const last = track.points[track.points.length - 1];
          if (!last) continue;
          if (wrapped.timestamp - last.t > 1.4) continue;
          const score = iou(last.rect, detection.rect);
          if (score > bestIoU) {
            bestIoU = score;
            bestTrack = track;
          }
        }
        if (!bestTrack) {
          bestTrack = { points: [] };
          tracks.push(bestTrack);
        }
        bestTrack.points.push({
          t: wrapped.timestamp,
          rect: detection.rect,
          score: detection.score,
        });
      }

      onProgress({
        phase: 'scanning',
        progress: 0.05 + 0.82 * ((framesScanned + 1) / timestamps.length),
        message: `Scanning for faces with ${scanLabel}…`,
        framesScanned,
        facesFound,
      });
    }
  } catch (err) {
    if ((err as Error).message === 'cancelled') throw err;
    console.warn('Face scan failed', err);
    throw new Error(
      `Face scanning with ${engineLabel} failed. Your browser may not support this face model.`,
    );
  }

  onProgress({
    phase: 'building',
    progress: 0.9,
    message: 'Building blur tracks…',
    framesScanned,
    facesFound,
  });

  // Split tracks where the face disappeared for a while.
  const segments: Track[] = [];
  for (const track of tracks) {
    let segment: Point[] = [];
    for (const point of track.points) {
      const prev = segment[segment.length - 1];
      if (prev && point.t - prev.t > 1.2) {
        if (segment.length) segments.push({ points: segment });
        segment = [];
      }
      segment.push(point);
    }
    if (segment.length) segments.push({ points: segment });
  }

  const minPoints = Math.max(2, Math.round(sampleRate * 0.5));
  const maxFaces = clamp(Math.round(settings.maxFaces), 1, 5);
  const padStart = 0.18;
  const padEnd = Math.max(0.25, 1.4 / sampleRate);
  const candidates = segments
    .filter((segment) => {
      const first = segment.points[0];
      const last = segment.points[segment.points.length - 1];
      return segment.points.length >= minPoints && last.t - first.t >= 0.45;
    })
    .sort((a, b) => {
      const areaA = Math.max(...a.points.map((p) => p.rect.w * p.rect.h));
      const areaB = Math.max(...b.points.map((p) => p.rect.w * p.rect.h));
      return areaB - areaA;
    });

  // maxFaces limits how many faces are blurred at the same time, not how many
  // separate appearances are allowed across the clip. Keep every temporally
  // disjoint track so a face that re-enters later is still masked.
  const usable: Track[] = [];
  for (const segment of candidates) {
    if (exceedsFaceLimit([...usable, segment], maxFaces, padStart, padEnd)) continue;
    usable.push(segment);
  }

  const regions: BlurRegion[] = [];
  usable.forEach((segment, index) => {
    const smoothed: Point[] = [];
    let prev: Rect | null = null;
    for (const point of segment.points) {
      const target = expand(point.rect, clamp(settings.padding, 0, 1.2));
      const rect: Rect = prev
        ? {
            x: prev.x + (target.x - prev.x) * 0.5,
            y: prev.y + (target.y - prev.y) * 0.5,
            w: prev.w + (target.w - prev.w) * 0.5,
            h: prev.h + (target.h - prev.h) * 0.5,
          }
        : target;
      prev = rect;
      smoothed.push({ ...point, rect });
    }
    const first = smoothed[0];
    const last = smoothed[smoothed.length - 1];
    const regionStart = clamp(first.t - padStart, start, end);
    const regionEnd = clamp(last.t + padEnd, start, end);
    if (regionEnd - regionStart < 0.25) return;
    regions.push({
      id: uid('face'),
      name: `Face ${index + 1}`,
      start: regionStart,
      end: regionEnd,
      effect: 'pixelate',
      strength: 50,
      shape: 'rect',
      keyframes: smoothed.map((point) => ({ t: point.t, rect: point.rect })),
      source: 'face',
      confidence: Math.max(...smoothed.map((p) => p.score)),
    });
  });

  onProgress({
    phase: 'done',
    progress: 1,
    message: regions.length
      ? `${regions.length} face track${regions.length === 1 ? '' : 's'} added`
      : 'No faces found in this range',
    framesScanned,
    facesFound,
  });

  return { regions, facesFound, framesScanned };
}
