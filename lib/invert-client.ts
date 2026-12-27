// The invert-polarity engine, entirely on the visitor's device: decode the
// file with the browser's own audio engine, flip the sign of every sample,
// keep the original channels and sample rate untouched, and write the WAV
// locally. Nothing uploads.

const MAX_BYTES = 100 * 1024 * 1024;
const FILE_EXTS = /\.(mp3|wav|m4a|aac|flac|ogg|oga|opus|webm|mp4|mov|aif|aiff)$/i;

/** seconds as m:ss */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type Decoded = {
  channels: Float32Array[];
  duration: number;
  sampleRate: number;
  peaks: Float32Array;
};

/** Peak buckets (positive magnitudes) for one waveform, mono-mixed. */
function peaksOf(channels: Float32Array[], duration: number): Float32Array {
  const buckets = Math.max(1, Math.min(320, Math.round(duration * 24)));
  const peaks = new Float32Array(buckets);
  const per = Math.max(1, Math.floor(channels[0].length / buckets));
  for (let b = 0; b < buckets; b += 1) {
    const start = b * per;
    const end = Math.min(start + per, channels[0].length);
    let peak = 0;
    for (let i = start; i < end; i += 1) {
      let v = 0;
      for (const ch of channels) v += ch[i];
      const a = Math.abs(v / channels.length);
      if (a > peak) peak = a;
    }
    peaks[b] = peak;
  }
  return peaks;
}

/** Decode with the browser's own engine, at the file's own rate and channels. */
export async function decodeOriginal(file: File): Promise<Decoded> {
  if (file.size > MAX_BYTES) throw Object.assign(new Error("too_large"), { code: "too_large" });
  if (!FILE_EXTS.test(file.name) && !/^audio|^video/.test(file.type)) {
    throw Object.assign(new Error("unsupported_format"), { code: "unsupported_format" });
  }
  let buffer: AudioBuffer;
  try {
    const ctx = new AudioContext();
    try {
      buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    } finally {
      void ctx.close();
    }
  } catch (error) {
    if ((error as { code?: string }).code) throw error;
    throw Object.assign(new Error("decode_failed"), { code: "decode_failed" });
  }
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c).slice());
  return { channels, duration: buffer.duration, sampleRate: buffer.sampleRate, peaks: peaksOf(channels, buffer.duration) };
}

/** A small synthetic speech-like sample (tones + noise), written locally as a WAV File. */
export function makeSampleFile(): File {
  const rate = 44100;
  const seconds = 3;
  const frames = rate * seconds;
  const data = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    const t = i / rate;
    // A voiced-looking fundamental with harmonics, plus steady hiss.
    const tone = 0.35 * Math.sin(2 * Math.PI * 160 * t)
      + 0.18 * Math.sin(2 * Math.PI * 320 * t)
      + 0.09 * Math.sin(2 * Math.PI * 480 * t);
    const gate = Math.max(0, Math.sin(2 * Math.PI * 1.2 * t));
    const hiss = 0.06 * (Math.random() * 2 - 1);
    data[i] = Math.max(-1, Math.min(1, tone * gate * 0.8 + hiss));
  }
  const blob = encodeWavFromBuffer([data], rate);
  return new File([blob], "polarity-sample.wav", { type: "audio/wav" });
}

/** 180-degree polarity flip: the sign of every sample of every channel. */
export function invertInPlace(channels: Float32Array[]): void {
  for (const ch of channels) for (let i = 0; i < ch.length; i += 1) ch[i] = -ch[i];
}

/** A 16-bit PCM WAV from the decoded buffer, channels and rate kept. */
export function encodeWavFromBuffer(channels: Float32Array[], sampleRate: number): Blob {
  const numCh = channels.length;
  const frames = channels[0].length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = frames * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < numCh; c += 1) {
      let v = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([out], { type: "audio/wav" });
}
