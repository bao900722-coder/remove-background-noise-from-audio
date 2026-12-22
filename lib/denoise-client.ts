// Client-side audio helpers for the on-device denoiser. Everything happens in
// the tab: decode whatever the browser can play down to 48 kHz mono, summarise
// waveform peaks for the drawing, encode 16-bit PCM WAV. No network calls.

export const TARGET_RATE = 48000;
export const FRAME_SIZE = 480; // RNNoise processes 480-sample frames at 48 kHz

export type DecodedAudio = {
  /** 48 kHz mono, padded to a whole number of RNNoise frames. */
  samples: Float32Array;
  /** Max |sample| per bucket over the unpadded signal. */
  peaksBefore: Float32Array;
  /** True duration of the decoded material, in seconds. */
  duration: number;
};

const PEAK_BUCKETS = 1440;

export function peaksOf(samples: Float32Array, buckets = PEAK_BUCKETS): Float32Array {
  const peaks = new Float32Array(buckets);
  if (samples.length === 0) return peaks;
  const perBucket = samples.length / buckets;
  const step = Math.max(1, Math.floor(perBucket / 512)); // scan a stride inside each bucket
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * perBucket);
    const end = Math.min(samples.length, Math.floor((b + 1) * perBucket));
    let peak = 0;
    for (let i = start; i < end; i += step) {
      const v = samples[i];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    peaks[b] = peak;
  }
  return peaks;
}

/** Decode any browser-playable audio (or video) file to 48 kHz mono. */
export async function decodeToMono48k(file: File | Blob): Promise<DecodedAudio> {
  const bytes = await file.arrayBuffer();
  // decodeAudioData keeps the file's own rate and channel count here; the
  // OfflineAudioContext render below normalises both (and resamples).
  const decoder = new OfflineAudioContext(1, 1, TARGET_RATE);
  const decoded = await decoder.decodeAudioData(bytes);

  const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
  const mixer = new OfflineAudioContext(1, frames, TARGET_RATE);
  const source = mixer.createBufferSource();
  source.buffer = decoded;
  source.connect(mixer.destination);
  source.start();
  const rendered = await mixer.startRendering();

  const channel = rendered.getChannelData(0);
  const unpadded = channel.length;
  const pad = (FRAME_SIZE - (unpadded % FRAME_SIZE)) % FRAME_SIZE;
  const samples = new Float32Array(unpadded + pad);
  samples.set(channel);

  return {
    samples,
    peaksBefore: peaksOf(channel),
    duration: decoded.duration,
  };
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** 48 kHz mono 16-bit PCM WAV of the cleaned samples. */
export function encodeWav16(samples: Float32Array, sampleRate = TARGET_RATE): Blob {
  const n = samples.length;
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, "data");
  view.setUint32(40, n * 2, true);

  let offset = 44;
  for (let i = 0; i < n; i++, offset += 2) {
    let s = samples[i];
    s = s < -1 ? -1 : s > 1 ? 1 : s;
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** A ~10 s reproducible clip: a voiced tone pattern mixed with steady
 * fan-like noise. Made entirely in the browser, so "try a sample" needs no
 * upload, no download and no server — and always produces the same input. */
export function makeNoisySampleFile(): File {
  const rate = TARGET_RATE;
  const seconds = 10;
  const n = rate * seconds;
  const out = new Float32Array(n);
  let fanState = 0;
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648 - 0.5;
  };
  // Steady fan-like noise: low-passed broadband hiss plus a 120 Hz hum.
  const hum = 2 * Math.PI * 120;
  for (let i = 0; i < n; i++) {
    fanState += 0.18 * (rand() - fanState); // one-pole low-pass on white noise
    out[i] = fanState * 1.4 + Math.sin((hum * i) / rate) * 0.018;
  }
  // Voiced syllables: ~140 Hz pitch with harmonics, one syllable every ~0.32 s,
  // with short pauses so the clip reads as speech-like, not a tone.
  const syllable = 0.32;
  const f0 = 138;
  for (let s = 0; s < seconds / syllable; s++) {
    if (s % 7 === 3) continue; // a breath pause
    const start = Math.floor(s * syllable * rate);
    const len = Math.floor(syllable * rate * 0.8);
    const drift = 1 + ((s % 5) - 2) * 0.012;
    for (let i = 0; i < len && start + i < n; i++) {
      const t = i / rate;
      const env = Math.min(1, i / (rate * 0.02)) * Math.min(1, (len - i) / (rate * 0.05));
      const pitch = f0 * drift;
      let v = 0;
      v += Math.sin(2 * Math.PI * pitch * t);
      v += Math.sin(4 * Math.PI * pitch * t) * 0.5;
      v += Math.sin(6 * Math.PI * pitch * t) * 0.25;
      v += Math.sin(8 * Math.PI * pitch * t) * 0.12;
      out[start + i] += (v / 1.9) * env * 0.5;
    }
  }
  // keep the mix clear of clipping
  for (let i = 0; i < n; i++) out[i] = out[i] < -0.98 ? -0.98 : out[i] > 0.98 ? 0.98 : out[i];
  const blob = encodeWav16(out, rate);
  return new File([blob], "noisy-sample.wav", { type: "audio/wav" });
}

/** m:ss for readouts. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
