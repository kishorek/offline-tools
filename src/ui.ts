export function qs<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node as T;
}

export type StatusKind = "idle" | "busy" | "ok" | "error";

export function setStatus(node: HTMLElement, kind: StatusKind, message: string) {
  node.dataset.kind = kind;
  node.textContent = message;
}

export function setProgress(wrap: HTMLElement, value: number | null) {
  const bar = wrap.querySelector("span");
  if (!(bar instanceof HTMLElement)) return;
  if (value === null) {
    wrap.hidden = true;
    wrap.removeAttribute("aria-valuenow");
    return;
  }
  const clamped = Math.max(0, Math.min(100, value));
  wrap.hidden = false;
  bar.style.width = `${clamped}%`;
  wrap.setAttribute("aria-valuenow", String(Math.round(clamped)));
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function bindFileInput(
  input: HTMLInputElement,
  onFile: (file: File) => void,
  accept?: (file: File) => boolean,
  onReject?: (message: string) => void,
) {
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (accept && !accept(file)) {
      onReject?.("That file type is not supported here.");
      return;
    }
    onFile(file);
  });
}

export function bindDrop(zone: HTMLElement, onFile: (file: File) => void, accept?: (file: File) => boolean, onReject?: (message: string) => void) {
  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    zone.dataset.drag = "true";
  });
  zone.addEventListener("dragleave", () => {
    delete zone.dataset.drag;
  });
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    delete zone.dataset.drag;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (accept && !accept(file)) {
      onReject?.("That file type is not supported here.");
      return;
    }
    onFile(file);
  });
}

/** Let a status line paint before a long task blocks the tab. */
export function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 30));
  });
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("This browser could not encode that image."));
        return;
      }
      resolve(blob);
    }, type, quality);
  });
}

export async function supportedImageTypes(): Promise<string[]> {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const types = ["image/jpeg", "image/webp", "image/png", "image/avif"];
  const supported: string[] = [];
  for (const type of types) {
    try {
      const blob = await canvasToBlob(canvas, type, 0.8);
      if (blob.size > 0 && blob.type === type) supported.push(type);
    } catch {
      /* This browser has no encoder for the type. */
    }
  }
  return supported.length ? supported : ["image/png"];
}
