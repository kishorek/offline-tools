import { cuesFromChunks, toSrt } from "../lib/srt";
import { stemName } from "../lib/format";
import { loadTransformers, progressLabel, progressValue } from "../ml";
import { bindDrop, bindFileInput, downloadBlob, qs, setProgress, setStatus, yieldToPaint } from "../ui";

type Chunk = { text: string; timestamp: [number | null, number | null] };

export function mountTranscribe(host: HTMLElement) {
  host.innerHTML = `
    <div class="bench document">
      <div>
        <div class="stage paper" id="stage">
          <div class="drop" id="drop">
            <p>Drop a WAV, MP3, M4A, or another recording this browser can play. English speech works best.</p>
            <button class="ghost" type="button" id="pick">Choose audio</button>
          </div>
          <textarea id="text" readonly hidden placeholder="The transcript will show up here."></textarea>
        </div>
        <div class="transport">
          <audio id="preview" controls hidden></audio>
          <p class="meta" id="meta"></p>
        </div>
      </div>
      <form class="controls" id="form">
        <div class="actions">
          <button class="primary" id="run" type="submit" disabled>Transcribe</button>
          <button class="ghost" id="replace" type="button" hidden>Choose another recording</button>
          <button class="ghost" id="save-txt" type="button" hidden>Download text</button>
          <button class="ghost" id="save-srt" type="button" hidden>Download SRT</button>
        </div>
        <p class="status" id="status" role="status"></p>
        <div class="progress" id="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Model download" hidden><span></span></div>
        <input id="file" type="file" accept="audio/*,video/*" hidden />
      </form>
    </div>
  `;

  const stage = qs<HTMLElement>(host, "#stage");
  const drop = qs<HTMLElement>(host, "#drop");
  const preview = qs<HTMLAudioElement>(host, "#preview");
  const meta = qs<HTMLElement>(host, "#meta");
  const text = qs<HTMLTextAreaElement>(host, "#text");
  const run = qs<HTMLButtonElement>(host, "#run");
  const replace = qs<HTMLButtonElement>(host, "#replace");
  const saveTxt = qs<HTMLButtonElement>(host, "#save-txt");
  const saveSrt = qs<HTMLButtonElement>(host, "#save-srt");
  const status = qs<HTMLElement>(host, "#status");
  const progress = qs<HTMLElement>(host, "#progress");
  const fileInput = qs<HTMLInputElement>(host, "#file");
  const form = qs<HTMLFormElement>(host, "#form");

  let file: File | null = null;
  let transcript = "";
  let srt = "";
  let previewUrl: string | null = null;
  let busy = false;

  const take = (next: File) => {
    file = next;
    transcript = "";
    srt = "";
    text.value = "";
    text.hidden = false;
    saveTxt.hidden = true;
    saveSrt.hidden = true;
    run.disabled = false;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(next);
    preview.src = previewUrl;
    preview.hidden = false;
    drop.hidden = true;
    replace.hidden = false;
    meta.textContent = next.name;
    setStatus(status, "idle", "Ready. The first run downloads the English model.");
    setProgress(progress, null);
  };

  const accept = (next: File) => next.type.startsWith("audio/") || next.type.startsWith("video/");
  bindFileInput(fileInput, take, accept, (message) => setStatus(status, "error", message));
  bindDrop(stage, take, accept, (message) => setStatus(status, "error", message));
  qs<HTMLButtonElement>(host, "#pick").addEventListener("click", () => fileInput.click());
  replace.addEventListener("click", () => fileInput.click());

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!file || busy) return;
    const current = file;
    busy = true;
    run.disabled = true;
    setStatus(status, "busy", "Loading Whisper…");
    setProgress(progress, 0);
    void transcribe(current, (info) => {
      const label = progressLabel(info);
      if (label) setStatus(status, "busy", label);
      const value = progressValue(info);
      if (value !== null) setProgress(progress, value);
    })
      .then((result) => {
        transcript = result.text.trim();
        srt = result.srt;
        text.value = transcript;
        saveTxt.hidden = !transcript;
        saveSrt.hidden = !srt;
        meta.textContent = current.name;
        setStatus(status, transcript ? "ok" : "idle", transcript ? "Transcribed." : "The model returned an empty transcript.");
        setProgress(progress, null);
      })
      .catch((error: unknown) => {
        setStatus(status, "error", error instanceof Error ? error.message : "Transcription failed. WAV or MP3 is the surest input.");
        setProgress(progress, null);
      })
      .finally(() => {
        busy = false;
        run.disabled = !file;
      });
  });

  saveTxt.addEventListener("click", () => {
    if (!file || !transcript) return;
    downloadBlob(new Blob([`${transcript}\n`], { type: "text/plain" }), `${stemName(file.name)}.txt`);
  });
  saveSrt.addEventListener("click", () => {
    if (!file || !srt) return;
    downloadBlob(new Blob([srt], { type: "text/plain" }), `${stemName(file.name)}.srt`);
  });
}

async function transcribe(file: File, onProgress: (info: import("@huggingface/transformers").ProgressInfo) => void) {
  const url = URL.createObjectURL(file);
  try {
    const { pipeline } = await loadTransformers();
    const model = await pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en", {
      device: "wasm",
      progress_callback: onProgress,
    });
    await yieldToPaint();
    const output = await model(url, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
    const value = (Array.isArray(output) ? output[0] : output) as { text?: string; chunks?: Chunk[] } | undefined;
    const text = value?.text ?? "";
    const chunks = value?.chunks ?? [];
    return { text, srt: toSrt(cuesFromChunks(chunks)) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
