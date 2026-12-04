export function fitLongestEdge(
  width: number,
  height: number,
  longest: number | null,
): { width: number; height: number } {
  if (!longest || longest <= 0 || width <= 0 || height <= 0) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const edge = Math.max(width, height);
  if (edge <= longest) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = longest / edge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
