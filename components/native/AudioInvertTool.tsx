"use client";

import { useEffect, useRef, useState } from "react";

import { Dropzone, PrimaryAction } from "../Layout";
import { track } from "../../lib/shipsite-events";
import { decodeToMono48k, encodeWav16, formatTime, makeNoisySampleFile, peaksOf, TARGET_RATE } from "../../lib/denoise-client";

const MAX_BYTES = 100 * 1024 * 1024;
const FILE_EXTS = /\.(mp3|wav|m4a|aac|flac|ogg|oga|opus|webm|mp4|mov|aif|aiff)$/i;
const BUCKETS = 720;

type Phase = "idle" | "working" | "done" | "error";

/** Waveform bars from the tool's own peak buckets; the same drawing the home tool uses. */
function drawPeaks(canvas: HTMLCanvasElement, peaks: Float32Array, varName: string) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 44;
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const color = getComputedStyle(canvas).getPropertyValue(varName).trim() || "#5d6d7d";
  let max = 0.001;
  for (let i = 0; i < peaks.length; i += 1) if (peaks[i] > max) max = peaks[i];
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  const slot = canvas.width / (peaks.length || 1);
  const bar = Math.max(1, slot * 0.62);
  for (let i = 0; i < peaks.length; i += 1) {
    const v = Math.min(1, peaks[i] / Math.max(max, 0.02));
    const bh = Math.max(dpr, v * canvas.height * 0.92);
    ctx.fillRect(i * slot + (slot - bar) / 2, (canvas.height - bh) / 2, bar, bh);
  }
}

function peaksFromSamples(samples: Float32Array): Float32Array {
  const peaks = new Float32Array(BUCKETS);
  const per = samples.length / BUCKETS || 1;
  const step = Math.max(1, Math.floor(per / 512));
  for (let b = 0; b < BUCKETS; b += 1) {
    const start = Math.floor(b * per);
    const end = Math.min(samples.length, Math.floor((b + 1) * per));
    let peak = 0;
    for (let i = start; i < end; i += step) {
      const a = samples[i] < 0 ? -samples[i] : samples[i];
      if (a > peak) peak = a;
    }
    peaks[b] = peak;
  }
  return peaks;
}

/** One before/after row: waveform, play/pause toggle, elapsed time. */
function PlayerRow({
  label, src, peaks, duration, color, register, claim,
}: {
  label: string;
  src: string;
  peaks: Float32Array;
  duration: number;
  color: "before" | "after";
  register: (el: HTMLAudioElement | null) => void;
  claim: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => drawPeaks(canvas, peaks, `--wave-${color}`);
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [peaks, color]);

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      claim();
      void el.play().catch(() => setPlaying(false));
    } else {
      el.pause();
    }
  }

  return (
    <div className="track" data-color={color}>
      <div className="track-head">
        <span className="track-label">{label}</span>
        <span className="track-time">
          {formatTime(at)} / {formatTime(duration)}
        </span>
      </div>
      <div className="wave" data-playing={playing ? "true" : undefined}>
        <canvas ref={canvasRef} role="img" aria-label={`${label} waveform`} />
      </div>
      <div className="track-controls">
        <button
          type="button"
          className={playing ? "play-btn playing" : "play-btn"}
          aria-label={playing ? `Pause ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}
          data-play-before={color === "before" ? "" : undefined}
          data-play-after={color === "after" ? "" : undefined}
          onClick={toggle}
        >
          {playing ? (
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><rect x="3" y="2" width="3.6" height="12" rx="1" /><rect x="9.4" y="2" width="3.6" height="12" rx="1" /></svg>
          ) : (
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.6a1 1 0 0 1 1.53-.85l8 5.4a1 1 0 0 1 0 1.7l-8 5.4A1 1 0 0 1 4 13.4z" /></svg>
          )}
        </button>
        <span className="track-note">{playing ? "Playing" : "Paused"}</span>
      </div>
      <audio
        ref={(el) => {
          audioRef.current = el;
          register(el);
        }}
        src={src}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setAt(0);
        }}
        onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
      />
    </div>
  );
}

/**
 * The audio-invert tool: decode → negate every sample → WAV export, all in
 * this tab (the same engine pattern as the home noise-removal tool). Includes
 * the built-in voiced sample so a visitor can hear the before/after without
 * a file of their own.
 */
export function AudioInvertTool() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<{
    beforeUrl: string;
    afterUrl: string;
    name: string;
    peaks: Float32Array;
    duration: number;
    sample: boolean;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<File | null>(null);
  const beforeUrlRef = useRef<string | null>(null);
  const afterUrlRef = useRef<string | null>(null);
  const playersRef = useRef<{ before: HTMLAudioElement | null; after: HTMLAudioElement | null }>({ before: null, after: null });

  useEffect(() => () => {
    if (beforeUrlRef.current) URL.revokeObjectURL(beforeUrlRef.current);
    if (afterUrlRef.current) URL.revokeObjectURL(afterUrlRef.current);
  }, []);

  function fail(text: string) {
    setPhase("error");
    setError(text);
  }

  async function run(file: File, isSample = false) {
    if (phase === "working") return;
    setError(null);
    setPhase("working");
    track("task_start", { lane: "device", sample: isSample, tool: "invert" });
    try {
      if (file.size > MAX_BYTES) {
        fail("That file is larger than the 100 MB limit — trim it and try again.");
        return;
      }
      const decoded = await decodeToMono48k(file);
      const inverted = new Float32Array(decoded.samples);
      for (let i = 0; i < inverted.length; i += 1) inverted[i] = -inverted[i];
      const beforeUrl = URL.createObjectURL(file);
      const afterBlob = encodeWav16(inverted, TARGET_RATE);
      const afterUrl = URL.createObjectURL(afterBlob);
      if (beforeUrlRef.current) URL.revokeObjectURL(beforeUrlRef.current);
      if (afterUrlRef.current) URL.revokeObjectURL(afterUrlRef.current);
      beforeUrlRef.current = beforeUrl;
      afterUrlRef.current = afterUrl;
      const base = (file.name.replace(/\.[^.]+$/, "").replace(/\s+/g, "-").slice(0, 60)) || "recording";
      setResult({
        beforeUrl,
        afterUrl,
        name: `${base}-inverted.wav`,
        peaks: peaksFromSamples(inverted),
        duration: decoded.duration,
        sample: isSample,
      });
      setFileName(file.name);
      setPhase("done");
      track("task_complete", { lane: "device", sample: isSample, tool: "invert", dur_s: Math.round(decoded.duration) });
    } catch {
      fail("This browser could not read that file — try a WAV or MP3.");
    }
  }

  async function pick(file: File) {
    if (!FILE_EXTS.test(file.name)) {
      fail("That file type is not supported — MP3, WAV, M4A, FLAC, OGG or WebM.");
      return;
    }
    fileRef.current = file;
    await run(file, false);
  }

  async function loadSample() {
    const sample = makeNoisySampleFile();
    fileRef.current = sample;
    setFileName(sample.name);
    await run(sample, true);
  }

  function claimPlay() {
    for (const el of [playersRef.current.before, playersRef.current.after]) {
      if (el && !el.paused) el.pause();
    }
  }

  const working = phase === "working";

  return (
    <div className="invert-tool" data-tool="audio-invert">
      <div
        className="invert-drop"
        data-primary-upload=""
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          const file = event.dataTransfer.files?.[0];
          if (file) void pick(file);
        }}
      >
        <Dropzone
          over={over}
          choose={working ? "Loading…" : "Load an audio file"}
          file={
            <input
              ref={inputRef}
              type="file"
              accept="audio/*,video/mp4,video/webm"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void pick(file);
                event.target.value = "";
              }}
            />
          }
        >
          <span className="ss-hint">Drop a recording here, or use the sample below. MP3, WAV, M4A, FLAC, OGG, WebM — up to 100 MB.</span>
        </Dropzone>
        <button type="button" className="ss-secondary invert-sample" data-demo-sample="" onClick={() => void loadSample()} disabled={working}>
          Use the built-in sample
        </button>
        {working ? <p className="ss-hint" role="status">Inverting — decoding and flipping the samples…</p> : null}
        {error ? <p className="ss-error" role="alert">{error}</p> : null}
      </div>

      {phase === "done" && result ? (
        <div className="invert-result" data-tool-output="" data-demo-result="" data-sample-run={result.sample ? "" : undefined}>
          <p className="invert-result-title">
            Inverted — {formatTime(result.duration)} · {result.sample ? "sample" : fileName}
          </p>
          <PlayerRow
            label="Before invert"
            src={result.beforeUrl}
            peaks={result.peaks}
            duration={result.duration}
            color="before"
            register={(el) => { playersRef.current.before = el; }}
            claim={claimPlay}
          />
          <PlayerRow
            label="After invert"
            src={result.afterUrl}
            peaks={result.peaks}
            duration={result.duration}
            color="after"
            register={(el) => { playersRef.current.after = el; }}
            claim={claimPlay}
          />
          <div className="invert-result-actions">
            <a className="ss-primary invert-download" data-demo-run="" href={result.afterUrl} download={result.name}>
              Download inverted WAV
            </a>
            <button
              type="button"
              className="ss-secondary"
              onClick={() => {
                const file = fileRef.current;
                if (file) void run(file, result.sample);
              }}
            >
              Invert again (undo)
            </button>
          </div>
          <p className="ss-hint">Flipping the sign twice returns your original waveform exactly — the operation is fully reversible.</p>
        </div>
      ) : null}
    </div>
  );
}

export default AudioInvertTool;
