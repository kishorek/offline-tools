import { AudioSample, type ConversionAudioOptions } from "mediabunny";
import { gainAt } from "./gain";

export type Loudness = {
  mute: boolean;
  /** Linear gain. 1 is unity, 2 is twice as loud. */
  volume: number;
  fadeIn: number;
  fadeOut: number;
  start: number;
  end: number;
};

function shapeSample(sample: AudioSample, start: number, duration: number, volume: number, fadeIn: number, fadeOut: number): AudioSample {
  const buffer = sample.toAudioBuffer();
  const local = sample.timestamp - start;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      const sampleValue = data[i] ?? 0;
      data[i] = sampleValue * gainAt(local + i / buffer.sampleRate, duration, volume, fadeIn, fadeOut);
    }
  }
  const [next] = AudioSample.fromAudioBuffer(buffer, sample.timestamp);
  return next ?? sample;
}

/** Mediabunny audio options for mute, volume, and fades. Unity with no fades copies the track. */
export function audioOptions(loud: Loudness): ConversionAudioOptions | undefined {
  if (loud.mute || loud.volume <= 0) return { discard: true };
  const duration = Math.max(0, loud.end - loud.start);
  const shaped = Math.abs(loud.volume - 1) > 0.001 || loud.fadeIn > 0.01 || loud.fadeOut > 0.01;
  if (!shaped) return undefined;
  return {
    forceTranscode: true,
    process: (sample) => shapeSample(sample, loud.start, duration, loud.volume, loud.fadeIn, loud.fadeOut),
  };
}
