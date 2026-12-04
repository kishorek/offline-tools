export type Cue = {
  start: number;
  end: number;
  text: string;
};

export function formatSrtTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

export function toSrt(cues: Cue[]): string {
  const blocks: string[] = [];
  let index = 1;
  for (const cue of cues) {
    const text = cue.text.trim();
    if (!text) continue;
    const end = Math.max(cue.end, cue.start + 0.2);
    blocks.push(`${index}\n${formatSrtTimestamp(cue.start)} --> ${formatSrtTimestamp(end)}\n${text}`);
    index += 1;
  }
  return blocks.length ? `${blocks.join("\n\n")}\n` : "";
}

export function cuesFromChunks(
  chunks: { text: string; timestamp: [number | null, number | null] }[],
): Cue[] {
  const cues: Cue[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (!chunk) continue;
    const start = chunk.timestamp[0] ?? 0;
    const nextStart = chunks[i + 1]?.timestamp[0];
    const end = chunk.timestamp[1] ?? (nextStart != null ? nextStart : start + 2);
    cues.push({ start, end, text: chunk.text });
  }
  return cues;
}
