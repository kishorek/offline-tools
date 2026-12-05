import type { FrameSource } from "./frames";
import { clamp } from "./motion";
import type { Keyframe, Rect } from "./scan-types";

const SINK_WIDTH = 480;
const SAMPLE_RATE = 8;
const SMOOTHING = 0.7;
const MIN_SCORE = 0.48;
/** Once a frame has failed, demand a stronger match before trusting the target again. */
const RECOVER_SCORE = 0.58;
const LOST_SCORE = 0.6;
/** Frames without a confident match before we stop trusting wide searches. */
const LOST_AFTER = 6;
const TEMPLATE_TARGET_SAMPLES = 1200;

interface GrayFrame {
  data: Float32Array;
  width: number;
  height: number;
}

interface Template {
  /** Sampled grayscale values of the tracked patch. */
  values: Float32Array;
  cols: number;
  rows: number;
  /** Spacing between samples in source pixels at scale 1. */
  step: number;
  /** Sample offsets for the current scale (relative to the patch origin). */
  dx: Int32Array;
  dy: Int32Array;
  spanX: number;
  spanY: number;
  mean: number;
  sd: number;
}

interface Match {
  x: number;
  y: number;
  score: number;
  /** Best score at least half a box away from the winner. */
  runnerUp: number;
  scale: number;
}

function readGray(canvas: HTMLCanvasElement | OffscreenCanvas): GrayFrame {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  const width = canvas.width;
  const height = canvas.height;
  if (!ctx) return { data: new Float32Array(width * height), width, height };
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const data = new Float32Array(width * height);
  for (let i = 0, j = 0; i < pixels.length; i += 4, j++) {
    data[j] = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
  }
  return { data, width, height };
}

function offsets(dx: Int32Array, dy: Int32Array) {
  return { dx, dy, spanX: dx[dx.length - 1] ?? 0, spanY: dy[dy.length - 1] ?? 0 };
}

function buildTemplate(
  frame: GrayFrame,
  x: number,
  y: number,
  width: number,
  height: number,
): Template | null {
  const step = Math.max(
    1,
    Math.ceil(Math.sqrt(Math.max(1, width * height) / TEMPLATE_TARGET_SAMPLES)),
  );
  const cols = Math.floor((width - 1) / step) + 1;
  const rows = Math.floor((height - 1) / step) + 1;
  if (cols < 4 || rows < 4) return null;

  const dx = new Int32Array(cols);
  const dy = new Int32Array(rows);
  for (let tx = 0; tx < cols; tx++) dx[tx] = tx * step;
  for (let ty = 0; ty < rows; ty++) dy[ty] = ty * step;

  const values = new Float32Array(cols * rows);
  let sum = 0;
  let sumSq = 0;
  for (let ty = 0; ty < rows; ty++) {
    const sy = clamp(y + dy[ty], 0, frame.height - 1);
    for (let tx = 0; tx < cols; tx++) {
      const sx = clamp(x + dx[tx], 0, frame.width - 1);
      const value = frame.data[sy * frame.width + sx];
      values[ty * cols + tx] = value;
      sum += value;
      sumSq += value * value;
    }
  }
  const n = cols * rows;
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const sd = Math.sqrt(variance);
  if (sd < 3) return null;
  return { values, cols, rows, step, ...offsets(dx, dy), mean, sd };
}

/** Same patch values, but sampled over a larger or smaller area to follow scale changes. */
function scaleTemplate(template: Template, scale: number): Template {
  if (Math.abs(scale - 1) < 0.001) return template;
  const dx = new Int32Array(template.cols);
  const dy = new Int32Array(template.rows);
  for (let tx = 0; tx < template.cols; tx++) dx[tx] = Math.round(tx * template.step * scale);
  for (let ty = 0; ty < template.rows; ty++) dy[ty] = Math.round(ty * template.step * scale);
  return { ...template, ...offsets(dx, dy) };
}

function refreshTemplate(
  frame: GrayFrame,
  x: number,
  y: number,
  template: Template,
  scale: number,
): Template | null {
  const step = template.step * scale;
  const dx = new Int32Array(template.cols);
  const dy = new Int32Array(template.rows);
  for (let tx = 0; tx < template.cols; tx++) dx[tx] = Math.round(tx * step);
  for (let ty = 0; ty < template.rows; ty++) dy[ty] = Math.round(ty * step);

  const values = new Float32Array(template.cols * template.rows);
  let sum = 0;
  let sumSq = 0;
  for (let ty = 0; ty < template.rows; ty++) {
    const sy = clamp(y + dy[ty], 0, frame.height - 1);
    for (let tx = 0; tx < template.cols; tx++) {
      const sx = clamp(x + dx[tx], 0, frame.width - 1);
      // Blend with the previous appearance so a single odd frame can't hijack the template.
      const previous = template.values[ty * template.cols + tx];
      const value = previous * 0.4 + frame.data[sy * frame.width + sx] * 0.6;
      values[ty * template.cols + tx] = value;
      sum += value;
      sumSq += value * value;
    }
  }
  const n = template.cols * template.rows;
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const sd = Math.sqrt(variance);
  if (sd < 3) return template;
  return {
    values,
    cols: template.cols,
    rows: template.rows,
    step,
    ...offsets(dx, dy),
    mean,
    sd,
  };
}

function scoreAt(frame: GrayFrame, template: Template, cx: number, cy: number): number {
  const { values, dx, dy, cols, rows, mean, sd } = template;
  const stride = frame.width;
  let sum = 0;
  let sumSq = 0;
  let corr = 0;
  for (let ty = 0; ty < rows; ty++) {
    let index = (cy + dy[ty]) * stride + cx;
    const row = ty * cols;
    for (let tx = 0; tx < cols; tx++) {
      const value = frame.data[index + dx[tx]];
      sum += value;
      sumSq += value * value;
      corr += values[row + tx] * value;
    }
  }
  const n = cols * rows;
  const meanS = sum / n;
  const varianceS = Math.max(1e-6, sumSq / n - meanS * meanS);
  const covariance = corr / n - mean * meanS;
  return covariance / (sd * Math.sqrt(varianceS) + 1e-6);
}

function search(
  frame: GrayFrame,
  template: Template,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
): Match {
  const maxX = Math.max(0, frame.width - template.spanX - 1);
  const maxY = Math.max(0, frame.height - template.spanY - 1);
  const minX = Math.max(0, Math.round(centerX) - radiusX);
  const maxSearchX = Math.min(maxX, Math.round(centerX) + radiusX);
  const minY = Math.max(0, Math.round(centerY) - radiusY);
  const maxSearchY = Math.min(maxY, Math.round(centerY) + radiusY);

  const minSep = Math.max(10, template.spanX * 0.5);
  const minSep2 = minSep * minSep;

  // Coarse pass: keep the strongest candidates so we can tell how clearly the
  // winner beats the best unrelated patch elsewhere in the search window.
  const candidates: { x: number; y: number; score: number }[] = [];
  for (let y = minY; y <= maxSearchY; y += 2) {
    for (let x = minX; x <= maxSearchX; x += 2) {
      const score = scoreAt(frame, template, x, y);
      if (score > 0.05) candidates.push({ x, y, score });
    }
  }
  if (candidates.length === 0) {
    return {
      x: clamp(Math.round(centerX), 0, maxX),
      y: clamp(Math.round(centerY), 0, maxY),
      score: -1,
      runnerUp: -1,
      scale: 1,
    };
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  let runnerUp = -1;
  for (let i = 1; i < candidates.length; i++) {
    const dx = candidates[i].x - best.x;
    const dy = candidates[i].y - best.y;
    if (dx * dx + dy * dy >= minSep2) {
      runnerUp = candidates[i].score;
      break;
    }
  }

  let refined = { ...best };
  for (let y = Math.max(minY, best.y - 2); y <= Math.min(maxSearchY, best.y + 2); y++) {
    for (let x = Math.max(minX, best.x - 2); x <= Math.min(maxSearchX, best.x + 2); x++) {
      const score = scoreAt(frame, template, x, y);
      if (score > refined.score) refined = { x, y, score };
    }
  }
  return { ...refined, runnerUp, scale: 1 };
}

/**
 * Picks the strongest match at the current scale, and only tries neighbouring
 * scales when the base match is weak (subject walking toward/away from camera).
 */
function searchWithScale(
  frame: GrayFrame,
  template: Template,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
): Match {
  let best = search(frame, template, centerX, centerY, radiusX, radiusY);
  if (best.score >= 0.6) return best;

  for (const scale of [0.88, 1.16]) {
    const view = scaleTemplate(template, scale);
    if (view.spanX + 1 > frame.width || view.spanY + 1 > frame.height) continue;
    const scaledRadiusX = Math.max(6, Math.round(radiusX * scale));
    const scaledRadiusY = Math.max(6, Math.round(radiusY * scale));
    const match = search(frame, view, centerX, centerY, scaledRadiusX, scaledRadiusY);
    if (match.score > best.score + 0.02) best = { ...match, scale };
  }
  return best;
}

export interface TrackResult {
  keyframes: Keyframe[];
  averageScore: number;
  lost: boolean;
}

/**
 * Template-matching tracker. Given a normalized rectangle, follows it through
 * the provided range by maximizing normalized cross-correlation in a local
 * search window around the predicted position. When the match stops being
 * distinctive the track holds its last confident position instead of jumping
 * to whatever patch happens to score best.
 */
export async function trackArea(
  source: FrameSource,
  rect: Rect,
  start: number,
  end: number,
  onProgress: (progress: number, message: string) => void,
  shouldCancel: () => boolean,
): Promise<TrackResult> {
  const duration = end - start;
  if (duration < 0.2) {
    throw new Error('The blur clip is too short to track. Make it longer first.');
  }

  const timestamps: number[] = [];
  for (let t = start; t < end - 1e-4; t += 1 / SAMPLE_RATE) timestamps.push(t);
  if (timestamps.length === 0) timestamps.push(start);

  const sink = source.framesAt(timestamps, SINK_WIDTH);
  const keyframes: Keyframe[] = [];
  let template: Template | null = null;
  let lastX = 0;
  let lastY = 0;
  let velocityX = 0;
  let velocityY = 0;
  let lostFrames = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  let processed = 0;

  try {
    for await (const wrapped of sink) {
      if (shouldCancel()) throw new Error('cancelled');
      if (!wrapped) continue;
      const canvas = wrapped.canvas;
      const frame = readGray(canvas);

      if (!template) {
        const width = clamp(Math.round(rect.w * frame.width), 16, frame.width - 2);
        const height = clamp(Math.round(rect.h * frame.height), 16, frame.height - 2);
        const x = clamp(Math.round(rect.x * frame.width), 0, frame.width - width);
        const y = clamp(Math.round(rect.y * frame.height), 0, frame.height - height);
        template = buildTemplate(frame, x, y, width, height);
        if (!template) {
          throw new Error(
            'That area has no visual detail to track. Draw the box around a distinct object or pattern.',
          );
        }
        lastX = x;
        lastY = y;
        keyframes.push({ t: wrapped.timestamp, rect: { ...rect } });
        onProgress(0.03, 'Tracking area…');
        processed++;
        continue;
      }

      // Predict where the patch should be next, then search around that point.
      const predictX = lastX + velocityX;
      const predictY = lastY + velocityY;
      const searchingBlindly = lostFrames >= LOST_AFTER;
      const radiusX = searchingBlindly
        ? Math.max(8, Math.round(template.spanX * 0.35))
        : Math.max(12, Math.round(template.spanX * 0.55 + Math.abs(velocityX) * 0.8 + 6));
      const radiusY = searchingBlindly
        ? Math.max(8, Math.round(template.spanY * 0.35))
        : Math.max(12, Math.round(template.spanY * 0.55 + Math.abs(velocityY) * 0.8 + 6));

      const match = searchWithScale(
        frame,
        template,
        predictX,
        predictY,
        radiusX,
        radiusY,
      );

      scoreSum += Math.max(0, match.score);
      scoreCount++;

      const threshold = searchingBlindly
        ? LOST_SCORE
        : lostFrames > 0
          ? RECOVER_SCORE
          : MIN_SCORE;
      // A high score can stand on its own; a mediocre one must clearly beat every
      // unrelated patch in the search window.
      const requiredMargin = match.score >= 0.85 ? 0.04 : 0.12;
      const distinct = match.score - match.runnerUp >= requiredMargin;
      const jump = Math.hypot(match.x - lastX, match.y - lastY);
      const boxSpan = match.scale * template.spanX;
      // Fast motion can legitimately move nearly a full box between samples, but a
      // big jump must be backed by a strong appearance match (not a new scene).
      const maxJump = Math.max(14, 1.4 * boxSpan + Math.hypot(velocityX, velocityY) * 1.2);
      const jumpOk = jump <= maxJump && (jump <= boxSpan * 0.6 || match.score >= 0.72);
      const confident = match.score >= threshold && distinct && jumpOk;

      if (confident) {
        const deltaX = match.x - lastX;
        const deltaY = match.y - lastY;
        velocityX = velocityX * 0.55 + deltaX * 0.45;
        velocityY = velocityY * 0.55 + deltaY * 0.45;
        lastX += deltaX * SMOOTHING;
        lastY += deltaY * SMOOTHING;
        lostFrames = 0;

        // Only refresh the template on strong, unambiguous, near-identical matches
        // so background patches can't slowly replace the tracked appearance.
        if (
          match.score > 0.7 &&
          match.score - match.runnerUp > 0.08 &&
          processed % 12 === 0
        ) {
          template =
            refreshTemplate(frame, Math.round(lastX), Math.round(lastY), template, match.scale) ??
            template;
        }
      } else {
        lostFrames++;
        velocityX *= 0.8;
        velocityY *= 0.8;
      }

      keyframes.push({
        t: wrapped.timestamp,
        rect: {
          x: clamp(lastX / frame.width, 0, 1 - rect.w),
          y: clamp(lastY / frame.height, 0, 1 - rect.h),
          w: rect.w,
          h: rect.h,
        },
      });

      processed++;
      const progress = 0.03 + 0.92 * (processed / timestamps.length);
      onProgress(
        progress,
        lostFrames > 12
          ? 'Target lost — holding the last known position'
          : `Tracking area… frame ${processed}/${timestamps.length}`,
      );
    }
  } catch (err) {
    if ((err as Error).message === 'cancelled') throw err;
    console.error(err);
    throw new Error('Tracking failed while decoding frames.');
  }

  if (keyframes.length === 0) {
    throw new Error('No frames could be decoded for tracking.');
  }

  const averageScore = scoreCount ? scoreSum / scoreCount : 0;
  if (averageScore < 0.2) {
    throw new Error(
      'Tracking lost the area immediately. Try a box with more contrast or a slower-moving subject.',
    );
  }

  onProgress(1, 'Area tracked');
  return { keyframes, averageScore, lost: lostFrames > 12 };
}
