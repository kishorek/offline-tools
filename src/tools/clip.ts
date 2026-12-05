import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  type ConversionOptions,
} from "mediabunny";
import { formatBytes, formatTime, stemName } from "../lib/format";
import { audioOptions } from "../lib/mix";
import { bindDrop, bindFileInput, downloadBlob, presentSelect, qs, setProgress, setStatus } from "../ui";

export function mountClip(host: HTMLElement) {
  const canEncode = typeof VideoEncoder !== "undefined";
  host.innerHTML = `
    <div class="bench">
      <div>
        <div class="stage" id="stage">
          <div class="drop" id="drop">
            <p>Drop a video. Trim, scale, rotate, or set the audio, then save an MP4.</p>
            <button class="ghost" type="button" id="pick">Choose video</button>
          </div>
          <video id="preview" controls hidden></video>
        </div>
        <p class="meta" id="meta"></p>
      </div>
      <form class="controls" id="form">
        <fieldset class="trim-field">
          <legend>Trim</legend>
          <div class="trim" id="trim">
            <div class="trim-fill" id="trim-fill"></div>
            <input id="start" name="start" type="range" min="0" max="0" step="0.01" value="0" disabled aria-label="Trim start" />
            <input id="end" name="end" type="range" min="0" max="0" step="0.01" value="0" disabled aria-label="Trim end" />
          </div>
          <p class="trim-readout" id="trim-readout">0:00 – 0:00</p>
        </fieldset>
        <label class="field">
          <span class="lbl">Longest edge</span>
          <select id="edge" name="edge">
            <option value="">Original</option>
            <option value="1920">1920</option>
            <option value="1280">1280</option>
            <option value="854">854</option>
            <option value="640">640</option>
          </select>
        </label>
        <label class="field">
          <span class="lbl">Rotate</span>
          <select id="rotate" name="rotate">
            <option value="0">0°</option>
            <option value="90">90°</option>
            <option value="180">180°</option>
            <option value="270">270°</option>
          </select>
        </label>
        <label class="check"><input id="mute" name="mute" type="checkbox" /> Mute</label>
        <label class="field">
          <span class="lbl slider-label"><span>Volume</span><span class="val" id="volume-val">100%</span></span>
          <input id="volume" name="volume" type="range" min="0" max="200" value="100" />
        </label>
        <div class="percent-grid">
          <label class="field">
            <span class="lbl slider-label"><span>Fade in</span><span class="val" id="fade-in-val">0.00s</span></span>
            <input id="fade-in" name="fade-in" type="range" min="0" max="5" step="0.05" value="0" />
          </label>
          <label class="field">
            <span class="lbl slider-label"><span>Fade out</span><span class="val" id="fade-out-val">0.00s</span></span>
            <input id="fade-out" name="fade-out" type="range" min="0" max="5" step="0.05" value="0" />
          </label>
        </div>
        <label class="field">
          <span class="lbl">Quality</span>
          <select id="quality" name="quality">
            <option value="" selected>Original</option>
            <option value="high">High</option>
            <option value="medium">Balanced</option>
            <option value="low">Small</option>
          </select>
        </label>
        <p class="note">Fades are applied on export. Preview loudness stops at 100%.</p>
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Export MP4</button>
          <button class="ghost" id="replace" type="button" hidden>Choose another video</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <div class="progress" id="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Export" hidden><span></span></div>
        <input id="file" type="file" accept="video/*" hidden />
      </form>
    </div>
  `;

  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const preview = qs<HTMLVideoElement>(host, "#preview");
  const meta = qs<HTMLElement>(host, "#meta");
  const start = qs<HTMLInputElement>(host, "#start");
  const end = qs<HTMLInputElement>(host, "#end");
  const trimFill = qs<HTMLElement>(host, "#trim-fill");
  const trimReadout = qs<HTMLElement>(host, "#trim-readout");
  const edge = qs<HTMLSelectElement>(host, "#edge");
  const rotate = qs<HTMLSelectElement>(host, "#rotate");
  const mute = qs<HTMLInputElement>(host, "#mute");
  const volume = qs<HTMLInputElement>(host, "#volume");
  const fadeIn = qs<HTMLInputElement>(host, "#fade-in");
  const fadeOut = qs<HTMLInputElement>(host, "#fade-out");
  const quality = qs<HTMLSelectElement>(host, "#quality");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const status = qs<HTMLElement>(host, "#status");
  const progress = qs<HTMLElement>(host, "#progress");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");

  let file: File | null = null;
  let duration = 0;
  let previewUrl: string | null = null;
  let busy = false;

  if (!canEncode) {
    setStatus(status, "error", "This browser cannot encode video. Clip desk needs WebCodecs, which current Chrome, Edge, and Safari provide.");
  }

  const take = async (next: File) => {
    file = next;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(next);
    preview.src = previewUrl;
    preview.hidden = false;
    drop.hidden = true;
    replace.hidden = false;
    run.disabled = !canEncode;
    setStatus(status, "busy", "Reading the video…");
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(next) });
    try {
      duration = await input.computeDuration();
      const track = await input.getPrimaryVideoTrack();
      const width = track ? await track.getDisplayWidth() : 0;
      const height = track ? await track.getDisplayHeight() : 0;
      start.disabled = false;
      end.disabled = false;
      start.max = String(duration);
      end.max = String(duration);
      start.value = "0";
      end.value = duration.toFixed(2);
      syncTrim();
      meta.textContent = `${formatBytes(next.size)} · ${width} × ${height} · ${formatTime(duration)}`;
      if (!track) {
        run.disabled = true;
        setStatus(status, "error", "That file has no video track.");
        return;
      }
      const warning = next.size > 250 * 1024 * 1024 ? " This file is large and may run the tab out of memory." : "";
      setStatus(status, "idle", canEncode ? `Ready.${warning}` : "Playback works here. Export needs a browser with WebCodecs.");
    } catch (error) {
      run.disabled = true;
      setStatus(status, "error", error instanceof Error ? error.message : "Could not read that video.");
    } finally {
      input.dispose();
    }
  };

  bindFileInput(fileInput, (next) => void take(next), (next) => next.type.startsWith("video/"), (message) => setStatus(status, "error", message));
  bindDrop(stage, (next) => void take(next), (next) => next.type.startsWith("video/"), (message) => setStatus(status, "error", message));
  const syncTrim = () => {
    const max = Number(end.max) || 0;
    let startAt = Number(start.value);
    let endAt = Number(end.value);
    if (endAt < startAt) {
      if (document.activeElement === start) {
        end.value = start.value;
        endAt = startAt;
      } else {
        start.value = end.value;
        startAt = endAt;
      }
    }
    trimReadout.textContent = `${formatTime(startAt)} – ${formatTime(endAt)}`;
    if (max > 0) {
      trimFill.style.left = `${(startAt / max) * 100}%`;
      trimFill.style.width = `${((endAt - startAt) / max) * 100}%`;
    }
  };
  start.addEventListener("input", syncTrim);
  end.addEventListener("input", syncTrim);
  presentSelect(edge);
  presentSelect(rotate);
  presentSelect(quality);
  const syncLoudness = () => {
    qs<HTMLElement>(host, "#volume-val").textContent = `${volume.value}%`;
    qs<HTMLElement>(host, "#fade-in-val").textContent = `${Number(fadeIn.value).toFixed(2)}s`;
    qs<HTMLElement>(host, "#fade-out-val").textContent = `${Number(fadeOut.value).toFixed(2)}s`;
    preview.muted = mute.checked || Number(volume.value) === 0;
    preview.volume = Math.min(1, Number(volume.value) / 100);
  };
  volume.addEventListener("input", syncLoudness);
  fadeIn.addEventListener("input", syncLoudness);
  fadeOut.addEventListener("input", syncLoudness);
  mute.addEventListener("change", syncLoudness);

  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!file || busy || !canEncode) return;
    const current = file;
    const startAt = Number(start.value);
    const endAt = Number(end.value);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) {
      setStatus(status, "error", "The end time has to be after the start time.");
      return;
    }
    if (endAt > duration + 0.05) {
      setStatus(status, "error", "The end time is past the end of the video.");
      return;
    }
    const rotation = Number(rotate.value);
    const clockwise = rotation === 90 || rotation === 180 || rotation === 270 ? rotation : 0;
    const longest = edge.value ? Number(edge.value) : null;
    busy = true;
    run.disabled = true;
    setProgress(progress, 0);
    setStatus(status, "busy", "Exporting…");
    void exportClip({
      file: current,
      startAt,
      endAt,
      duration,
      rotate: clockwise,
      longest,
      mute: mute.checked,
      volume: Number(volume.value) / 100,
      fadeIn: Number(fadeIn.value),
      fadeOut: Number(fadeOut.value),
      quality: quality.value === "high" || quality.value === "medium" || quality.value === "low" ? quality.value : "",
      onProgress: (value) => setProgress(progress, value * 100),
    })
      .then((blob) => {
        downloadBlob(blob, `${stemName(current.name)}.mp4`);
        setStatus(status, "ok", `Saved ${formatBytes(blob.size)}. Tags were removed.`);
        setProgress(progress, null);
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Export failed.");
        setProgress(progress, null);
      })
      .finally(() => {
        busy = false;
        run.disabled = !file || !canEncode;
      });
  });
}

async function exportClip(options: {
  file: File;
  startAt: number;
  endAt: number;
  duration: number;
  rotate: 0 | 90 | 180 | 270;
  longest: number | null;
  mute: boolean;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  quality: "" | "high" | "medium" | "low";
  onProgress: (value: number) => void;
}): Promise<Blob> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(options.file) });
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target,
  });
  const trim = options.startAt > 0.05 || options.endAt < options.duration - 0.05
    ? { start: options.startAt, end: options.endAt }
    : undefined;
  const conversionOptions: ConversionOptions = {
    input,
    output,
    tracks: "primary",
    tags: {},
    trim,
    audio: audioOptions({
      mute: options.mute,
      volume: options.volume,
      fadeIn: options.fadeIn,
      fadeOut: options.fadeOut,
      start: options.startAt,
      end: options.endAt,
    }),
    video: async (track) => {
      const width = await track.getDisplayWidth();
      const settings: {
        width?: number;
        rotate?: 0 | 90 | 180 | 270;
        quality?: Quality;
        forceTranscode?: boolean;
      } = {};
      if (options.longest && width > options.longest) settings.width = options.longest;
      if (options.rotate) settings.rotate = options.rotate;
      if (options.quality) {
        settings.quality = new Quality(options.quality);
        settings.forceTranscode = true;
      }
      return settings;
    },
  };
  try {
    const conversion = await Conversion.init(conversionOptions);
    const videoKept = conversion.utilizedTracks.some((track) => track.isVideoTrack());
    if (!conversion.isValid || !videoKept) {
      const reason = conversion.discardedTracks.find((entry) => entry.track.isVideoTrack())?.reason;
      throw new Error(
        reason === "undecodable_source_codec" || reason === "no_encodable_target_codec"
          ? "This browser cannot decode or re-encode that video."
          : "That video could not be exported.",
      );
    }
    const audioFailed = conversion.discardedTracks.some(
      (entry) => entry.track.type === "audio" && entry.reason !== "discarded_by_user",
    );
    if (audioFailed) {
      throw new Error("This browser cannot re-encode the audio for that volume or fade.");
    }
    conversion.onProgress = options.onProgress;
    await conversion.execute();
    if (!target.buffer) throw new Error("Export produced an empty file.");
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}
