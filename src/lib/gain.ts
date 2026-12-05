/** Linear fade envelope. Volume is a gain from 0 to 2. Time is seconds from the export start. */
export function gainAt(time: number, duration: number, volume: number, fadeIn: number, fadeOut: number): number {
  const level = Math.min(2, Math.max(0, Number.isFinite(volume) ? volume : 1));
  if (!(duration > 0)) return level;
  const t = Math.min(duration, Math.max(0, time));
  const fadeInEnd = Math.min(duration, Math.max(0, fadeIn));
  const fadeOutStart = Math.max(fadeInEnd, duration - Math.max(0, fadeOut));
  if (fadeInEnd > 0.01 && t < fadeInEnd) return level * (t / fadeInEnd);
  if (duration - fadeOutStart > 0.01 && t > fadeOutStart) {
    return level * ((duration - t) / (duration - fadeOutStart));
  }
  return level;
}
