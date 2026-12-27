// On-device noise reduction worker. RNNoise (github.com/xiph/rnnoise), compiled
// to WASM by @echogarden/rnnoise-wasm 0.2.0, runs here off the main thread: the
// page hands over 48 kHz mono samples, this worker processes 480-sample frames
// and returns the denoised samples plus a waveform peak summary. Files served
// same-origin from /vendor/rnnoise/ (licence: COPYING beside them); no upload,
// no network call happens in here.

import initRNNoise from "/vendor/rnnoise/rnnoise.js";

let module_ = null; // emscripten module once the wasm is ready
let statePtr = 0; // RNNoise DenoiseState*
let cancelled = false;

async function runtime() {
  if (!module_) {
    // locateFile defaults to the glue's own URL, so rnnoise.wasm is fetched
    // from /vendor/rnnoise/ next to this import.
    module_ = await initRNNoise();
  }
  if (!statePtr) {
    statePtr = module_._rnnoise_create(0);
    if (!statePtr) throw new Error("state_create_failed");
  }
  return module_;
}

// Keep the worker's event loop responsive while a long pass runs, so progress
// messages keep flowing and a cancellation is seen.
function tick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "cancel") {
    cancelled = true;
    return;
  }
  if (msg.type !== "denoise") return;

  cancelled = false;
  const jobId = msg.jobId ?? 0;
  try {
    const M = await runtime();
    const frameSize = M._rnnoise_get_frame_size() || 480;
    const samples = new Float32Array(msg.samples); // transferred ArrayBuffer
    const frames = Math.floor(samples.length / frameSize);
    if (frames < 1) throw new Error("too_short");
    const produced = frames * frameSize;

    // Noise-floor measure, in dB: frame RMS over 100 ms frames, 10th percentile
    // — the level a steady noise sits at. Loudness-preserving denoisers leave
    // the overall RMS untouched; the floor is what actually moves.
    const floorRms = (from) => {
      const win = 4800;
      const dbs = [];
      for (let i = 0; i + win <= from.length; i += win) {
        let sum = 0;
        for (let j = i; j < i + win; j++) sum += from[j] * from[j];
        const r = Math.sqrt(sum / win);
        if (r > 1e-7) dbs.push(20 * Math.log10(r));
      }
      if (!dbs.length) return -Infinity;
      dbs.sort((a, b) => a - b);
      return dbs[Math.min(dbs.length - 1, Math.floor(dbs.length * 0.1))];
    };
    const inFloor = floorRms(samples);

    const bytesPerFrame = frameSize * 4;
    const inPtr = M._malloc(bytesPerFrame);
    const outPtr = M._malloc(bytesPerFrame);
    if (!inPtr || !outPtr) throw new Error("alloc_failed");

    try {
      const strength = Math.min(1, Math.max(0, typeof msg.strength === "number" ? msg.strength : 1));
      const dry = 1 - strength;
      const heap = M.HEAPF32;
      const heapIn = inPtr >> 2;
      const heapOut = outPtr >> 2;
      const out = new Float32Array(produced);

      // Fixed-length peak summary for the waveform drawing: max |sample| per bucket.
      const buckets = 1440;
      const peaks = new Float32Array(buckets);
      const perBucket = produced / buckets;

      let speechSum = 0;
      const started = Date.now();
      let lastReport = 0;

      for (let f = 0; f < frames; f++) {
        if (cancelled) {
          postMessage({ type: "cancelled", jobId });
          return;
        }
        const offset = f * frameSize;
        heap.set(samples.subarray(offset, offset + frameSize), heapIn);
        const prob = M._rnnoise_process_frame(statePtr, outPtr, inPtr);
        out.set(heap.subarray(heapOut, heapOut + frameSize), offset);
        speechSum += prob;
        if (dry > 0) {
          for (let i = 0; i < frameSize; i++) {
            out[offset + i] = samples[offset + i] * dry + out[offset + i] * strength;
          }
        }

        const framePeak = (function () {
          let peak = 0;
          for (let i = 0; i < frameSize; i++) {
            const v = out[offset + i];
            const a = v < 0 ? -v : v;
            if (a > peak) peak = a;
          }
          return peak;
        })();
        const bStart = Math.min(buckets - 1, Math.floor(offset / perBucket));
        const bEnd = Math.min(buckets - 1, Math.floor((offset + frameSize - 1) / perBucket));
        for (let b = bStart; b <= bEnd; b++) {
          if (framePeak > peaks[b]) peaks[b] = framePeak;
        }

        const now = Date.now();
        if (now - lastReport > 120 || f === frames - 1) {
          lastReport = now;
          postMessage({
            type: "progress",
            jobId,
            ratio: (f + 1) / frames,
            done: f + 1,
            total: frames,
            elapsedMs: now - started,
          });
          await tick();
        }
      }

      // Noise removed, in dB, measured after the loop so the output is filled:
      const noiseDb = Math.min(60, Math.max(0, inFloor - floorRms(out)));

      postMessage(
        {
          type: "done",
          jobId,
          samples: out.buffer,
          noiseDb,
          peaksAfter: peaks.buffer,
          frames,
          frameSize,
          speechProb: speechSum / frames,
          elapsedMs: Date.now() - started,
        },
        [out.buffer, peaks.buffer],
      );
    } finally {
      M._free(inPtr);
      M._free(outPtr);
    }
  } catch (error) {
    postMessage({ type: "error", jobId, message: String((error && error.message) || error) });
  }
};
