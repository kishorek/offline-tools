/** Shared shapes for the face, text, and area scans. */
export type Rect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type Keyframe = {
  t: number;
  rect: Rect;
};

export type RegionSource = "manual" | "face" | "text";
export type FaceDetectorEngine = "mediapipe" | "retinaface";

export type BlurRegion = {
  id: string;
  name: string;
  start: number;
  end: number;
  effect: "blur" | "pixelate";
  strength: number;
  shape: "rect" | "ellipse";
  keyframes: Keyframe[];
  source: RegionSource;
  confidence?: number;
};

export type FaceScanSettings = {
  engine: FaceDetectorEngine;
  sampleRate: number;
  minConfidence: number;
  padding: number;
  maxFaces: number;
  smallFaces: boolean;
};

export type TextScanSettings = {
  sampleRate: number;
  minConfidence: number;
};

export type TextScanProgress = {
  phase: "idle" | "model" | "scanning" | "building" | "done" | "error";
  progress: number;
  message: string;
  framesScanned: number;
  linesFound: number;
};

export type FaceScanProgress = {
  phase: "idle" | "model" | "scanning" | "building" | "done" | "error";
  progress: number;
  message: string;
  framesScanned: number;
  facesFound: number;
};
