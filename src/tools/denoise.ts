import { Rnnoise } from "@shiguredo/rnnoise-wasm";
import { formatBytes, stemName } from "../lib/format";
import { encodeWav } from "../lib/wav";
import { bindDrop, bindFileInput, downloadBlob, qs, setStatus, yieldToPaint } from "../ui";

const SAMPLE_RATE = 48000;
const MAX_SECONDS = 30 * 60;

export function mountDenoise(host: HTMLElement) {
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a recording. Steady hiss, hum, and fan noise are what this is for.</p>
            <button class="ghost" type="button" id="pick">Choose audio</button>
          </div>
          <canvas id="wave" class="wave" hidden></canvas>
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Reduce noise</button>
          <button class="ghost" id="replace" type="button" hidden>Choose another recording</button>
          <button class="ghost" id="play-original" type="button" hidden>Play original</button>
          <button class="ghost" id="play-clean" type="button" hidden>Play cleaned</button>
          <button class="ghost" id="download" type="button" hidden>Download WAV</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <input id="file" type="file" accept="audio/*" hidden />
      </form>
    </div>
  `;

  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const wave = qs<HTMLCanvasElement>(host, "#wave");
  const meta = qs<HTMLElement>(host, "#meta");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const playOriginal = qs<HTMLButtonElement>(host, "#play-original");
  const playClean = qs<HTMLButtonElement>(host, "#play-clean");
  const download = qs<HTMLButtonElement>(host, "#download");
  const status = qs<HTMLElement>(host, "#status");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");

  let file: File | null = null;
  let original: AudioBuffer | null = null;
  let cleaned: Float32Array | null = null;
  let player: AudioContext | null = null;
  let playing: AudioBufferSourceNode | null = null;
  let busy = false;

  const stop = () => {
    playing?.stop();
    playing = null;
  };

  const play = (buffer: AudioBuffer) => {
    stop();
    player ??= new AudioContext();
    const source = player.createBufferSource();
    source.buffer = buffer;
    source.connect(player.destination);
    source.start();
    playing = source;
  };

  const take = async (next: File) => {
    stop();
    file = next;
    original = null;
    cleaned = null;
    playOriginal.hidden = true;
    playClean.hidden = true;
    download.hidden = true;
    drop.hidden = true;
    wave.hidden = true;
    replace.hidden = false;
    meta.textContent = `${next.name} · ${formatBytes(next.size)}`;
    setStatus(status, "busy", "Reading the recording…");
    try {
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(await next.arrayBuffer());
      await ctx.close();
      if (decoded.duration > MAX_SECONDS) {
        run.disabled = true;
        setStatus(status, "error", "This build stops at 30 minutes so the tab stays usable.");
        return;
      }
      original = decoded;
      run.disabled = false;
      playOriginal.hidden = false;
      wave.hidden = false;
      await yieldToPaint();
      paintWave(wave, decoded.getChannelData(0), null);
      setStatus(status, "idle", `${decoded.duration.toFixed(1)} seconds, ${decoded.sampleRate} Hz. Ready.`);
    } catch {
      drop.hidden = false;
      wave.hidden = true;
      replace.hidden = true;
      run.disabled = true;
      setStatus(status, "error", "This browser could not decode that audio. WAV, MP3, or FLAC is the sure path.");
    }
  };

  bindFileInput(fileInput, (next) => void take(next), (next) => next.type.startsWith("audio/"), (message) => setStatus(status, "error", message));
  bindDrop(stage, (next) => void take(next), (next) => next.type.startsWith("audio/"), (message) => setStatus(status, "error", message));
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());
  playOriginal.addEventListener("click", () => {
    if (original) play(original);
  });
  playClean.addEventListener("click", () => {
    if (!cleaned) return;
    player ??= new AudioContext();
    const buffer = player.createBuffer(1, cleaned.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(cleaned);
    play(buffer);
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!original || busy) return;
    const source = original;
    busy = true;
    run.disabled = true;
    setStatus(status, "busy", "Reducing noise…");
    void denoiseBuffer(source)
      .then((samples) => {
        cleaned = samples;
        playClean.hidden = false;
        download.hidden = false;
        if (original) paintWave(wave, original.getChannelData(0), samples);
        setStatus(status, "ok", "Cleaned. Compare the two playback buttons, then download the WAV.");
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Noise reduction failed.");
      })
      .finally(() => {
        busy = false;
        run.disabled = !original;
      });
  });

  download.addEventListener("click", () => {
    if (!cleaned || !file) return;
    downloadBlob(encodeWav(cleaned, SAMPLE_RATE), `${stemName(file.name)}-denoised.wav`);
  });
}

function paintWave(canvas: HTMLCanvasElement, original: Float32Array, cleaned: Float32Array | null) {
  const width = Math.max(320, Math.floor(canvas.clientWidth || canvas.parentElement?.clientWidth || 640));
  const height = Math.max(160, Math.floor(canvas.clientHeight || 220));
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = "rgba(244, 240, 231, 0.2)";
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();
  const gain = 0.92 / Math.max(peakOf(original), 1e-4);
  drawPeaks(ctx, original, width, height, gain, "rgba(244, 240, 231, 0.45)");
  if (cleaned) drawPeaks(ctx, cleaned, width, height, gain, "#e7d2b8");
}

function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 16) {
    const value = Math.abs(samples[i] ?? 0);
    if (value > peak) peak = value;
  }
  return peak;
}

function drawPeaks(ctx: CanvasRenderingContext2D, samples: Float32Array, width: number, height: number, gain: number, color: string) {
  const step = Math.max(1, Math.floor(samples.length / width));
  ctx.fillStyle = color;
  for (let x = 0; x < width; x += 1) {
    let min = 1;
    let max = -1;
    const start = x * step;
    const end = Math.min(samples.length, start + step);
    for (let i = start; i < end; i += 1) {
      const value = samples[i] ?? 0;
      if (value < min) min = value;
      if (value > max) max = value;
    }
    const top = (1 - Math.max(-1, Math.min(1, max * gain))) * 0.5 * height;
    const bottom = (1 - Math.max(-1, Math.min(1, min * gain))) * 0.5 * height;
    ctx.fillRect(x, top, 1, Math.max(1, bottom - top));
  }
}

async function denoiseBuffer(buffer: AudioBuffer): Promise<Float32Array> {
  const offline = new OfflineAudioContext(1, Math.ceil(buffer.duration * SAMPLE_RATE), SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  const mono = rendered.getChannelData(0);
  const scaled = new Float32Array(mono.length);
  for (let i = 0; i < mono.length; i += 1) scaled[i] = Math.max(-1, Math.min(1, mono[i] ?? 0)) * 32768;
  await yieldToPaint();
  const rnnoise = await Rnnoise.load();
  const state = rnnoise.createDenoiseState();
  const frame = new Float32Array(rnnoise.frameSize);
  try {
    for (let offset = 0; offset < scaled.length; offset += rnnoise.frameSize) {
      frame.fill(0);
      frame.set(scaled.subarray(offset, Math.min(offset + rnnoise.frameSize, scaled.length)));
      state.processFrame(frame);
      const count = Math.min(rnnoise.frameSize, scaled.length - offset);
      scaled.set(frame.subarray(0, count), offset);
    }
  } finally {
    state.destroy();
  }
  const cleaned = new Float32Array(scaled.length);
  for (let i = 0; i < scaled.length; i += 1) cleaned[i] = Math.max(-1, Math.min(1, (scaled[i] ?? 0) / 32768));
  return cleaned;
}
