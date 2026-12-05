export type AdjustParams = {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  exposure: number;
  highlights: number;
  shadows: number;
  tint: number;
  vibrance: number;
  gamma: number;
};

export const NEUTRAL_ADJUST: AdjustParams = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  tint: 0,
  vibrance: 0,
  gamma: 1,
};

export type FilterPreset =
  | "none"
  | "grayscale"
  | "sepia"
  | "invert"
  | "blur"
  | "sharpen"
  | "emboss"
  | "edge"
  | "posterize"
  | "vignette";

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clampUnit((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function isNeutralAdjust(adjust: AdjustParams): boolean {
  return (
    adjust.brightness === 0 &&
    adjust.contrast === 0 &&
    adjust.saturation === 0 &&
    adjust.temperature === 0 &&
    adjust.exposure === 0 &&
    adjust.highlights === 0 &&
    adjust.shadows === 0 &&
    adjust.tint === 0 &&
    adjust.vibrance === 0 &&
    adjust.gamma === 1
  );
}

export function tonePixel(r: number, g: number, b: number, adjust: AdjustParams): { r: number; g: number; b: number } {
  let red = r;
  let green = g;
  let blue = b;
  const exposure = 2 ** (Math.max(-100, Math.min(100, adjust.exposure)) / 100);
  red *= exposure;
  green *= exposure;
  blue *= exposure;

  const bright = (Math.max(-100, Math.min(100, adjust.brightness)) / 100) * 255;
  red += bright;
  green += bright;
  blue += bright;

  const contrast = 1 + Math.max(-100, Math.min(100, adjust.contrast)) / 100;
  red = (red - 128) * contrast + 128;
  green = (green - 128) * contrast + 128;
  blue = (blue - 128) * contrast + 128;

  const luma = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
  const shadowLift = (Math.max(-100, Math.min(100, adjust.shadows)) / 100) * 80 * (1 - smoothstep(0, 0.5, luma));
  const highLift = (Math.max(-100, Math.min(100, adjust.highlights)) / 100) * 80 * smoothstep(0.5, 1, luma);
  red += shadowLift + highLift;
  green += shadowLift + highLift;
  blue += shadowLift + highLift;

  const gamma = Math.min(3, Math.max(0.2, adjust.gamma));
  const gammaExp = 1 / gamma;
  red = 255 * clampUnit(red / 255) ** gammaExp;
  green = 255 * clampUnit(green / 255) ** gammaExp;
  blue = 255 * clampUnit(blue / 255) ** gammaExp;

  const temperature = Math.max(-100, Math.min(100, adjust.temperature)) / 100;
  red += temperature * 40;
  blue -= temperature * 40;
  const tint = Math.max(-100, Math.min(100, adjust.tint)) / 100;
  green -= tint * 30;
  red += tint * 12;
  blue += tint * 12;

  const gray = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const maxChannel = Math.max(red, green, blue);
  const minChannel = Math.min(red, green, blue);
  const chroma = maxChannel <= 0 ? 0 : (maxChannel - minChannel) / 255;
  const amount =
    Math.max(-100, Math.min(100, adjust.saturation)) / 100 +
    (Math.max(-100, Math.min(100, adjust.vibrance)) / 100) * (1 - chroma);
  red = gray + (red - gray) * (1 + amount);
  green = gray + (green - gray) * (1 + amount);
  blue = gray + (blue - gray) * (1 + amount);
  return { r: clampByte(red), g: clampByte(green), b: clampByte(blue) };
}

export function applyTone(data: Uint8ClampedArray, adjust: AdjustParams): void {
  if (isNeutralAdjust(adjust)) return;
  for (let i = 0; i < data.length; i += 4) {
    const pixel = tonePixel(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, adjust);
    data[i] = pixel.r;
    data[i + 1] = pixel.g;
    data[i + 2] = pixel.b;
  }
}

const POINT_FILTERS = new Set<FilterPreset>(["grayscale", "sepia", "invert", "posterize", "vignette"]);
const KERNELS: Record<"sharpen" | "emboss" | "edge", number[]> = {
  sharpen: [0, -1, 0, -1, 5, -1, 0, -1, 0],
  emboss: [-2, -1, 0, -1, 1, 1, 0, 1, 2],
  edge: [-1, -1, -1, -1, 8, -1, -1, -1, -1],
};

function blend(base: number, effect: number, amount: number): number {
  return clampByte(base * (1 - amount) + effect * amount);
}

function at(src: Uint8ClampedArray, width: number, height: number, x: number, y: number, channel: number): number {
  const xx = Math.max(0, Math.min(width - 1, x));
  const yy = Math.max(0, Math.min(height - 1, y));
  return src[(yy * width + xx) * 4 + channel] ?? 0;
}

export function applyFilter(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  preset: FilterPreset,
  intensity: number,
): void {
  const amount = clampUnit(intensity);
  if (preset === "none" || preset === "blur" || amount <= 0 || width <= 0 || height <= 0) return;
  const source = new Uint8ClampedArray(data);
  if (POINT_FILTERS.has(preset)) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        const r = source[i] ?? 0;
        const g = source[i + 1] ?? 0;
        const b = source[i + 2] ?? 0;
        let er = r;
        let eg = g;
        let eb = b;
        if (preset === "grayscale") {
          const yLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          er = eg = eb = yLuma;
        } else if (preset === "sepia") {
          er = r * 0.393 + g * 0.769 + b * 0.189;
          eg = r * 0.349 + g * 0.686 + b * 0.168;
          eb = r * 0.272 + g * 0.534 + b * 0.131;
        } else if (preset === "invert") {
          er = 255 - r;
          eg = 255 - g;
          eb = 255 - b;
        } else if (preset === "posterize") {
          const step = 255 / 3;
          er = Math.round(Math.round(r / step) * step);
          eg = Math.round(Math.round(g / step) * step);
          eb = Math.round(Math.round(b / step) * step);
        } else if (preset === "vignette") {
          const dx = (x + 0.5) / width - 0.5;
          const dy = (y + 0.5) / height - 0.5;
          const dist = Math.hypot(dx * 2, dy * 2);
          const shade = 1 - smoothstep(0.45, 1.15, dist);
          er = r * shade;
          eg = g * shade;
          eb = b * shade;
        }
        data[i] = blend(r, er, amount);
        data[i + 1] = blend(g, eg, amount);
        data[i + 2] = blend(b, eb, amount);
      }
    }
    return;
  }
  const kernel = KERNELS[preset as "sharpen" | "emboss" | "edge"];
  if (!kernel) return;
  const bias = preset === "emboss" ? 128 : 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = bias;
        let k = 0;
        for (let ky = -1; ky <= 1; ky += 1) {
          for (let kx = -1; kx <= 1; kx += 1) {
            sum += at(source, width, height, x + kx, y + ky, channel) * (kernel[k] ?? 0);
            k += 1;
          }
        }
        data[i + channel] = blend(source[i + channel] ?? 0, sum, amount);
      }
    }
  }
}
