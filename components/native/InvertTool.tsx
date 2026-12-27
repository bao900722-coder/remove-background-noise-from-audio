"use client";

import { useEffect, useRef, useState } from "react";
import { Dropzone, PrimaryAction } from "../Layout";
import { SiteEvents } from "../SiteEvents";
import { decodeOriginal, encodeWavFromBuffer, formatTime, invertInPlace, makeSampleFile } from "../../lib/invert-client";
import { track } from "../../lib/shipsite-events";
import type { UiStrings } from "../../lib/ui-strings";

type Phase = "idle" | "working" | "done" | "error";
type Done = {
  url: string;
  originalUrl: string;
  name: string;
  duration: number;
  channels: number;
  sampleRate: number;
  peaks: Float32Array;
};

const beforeStore: { current: HTMLAudioElement | null } = { current: null };
const afterStore: { current: HTMLAudioElement | null } = { current: null };

function drawPeaks(canvas: HTMLCanvasElement, peaks: Float32Array, varName: string) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 56;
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

/** One before/after track: waveform, play/pause toggle, seek bar. */
function Track({ label, waveLabel, playLabel, pauseLabel, seekLabel, peaks, src, duration, color, otherRef }: {
  label: string; waveLabel: string; playLabel: string; pauseLabel: string; seekLabel: string;
  peaks: Float32Array; src: string; duration: number; color: "before" | "after";
  otherRef: { current: HTMLAudioElement | null };
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);

  // Waveform redraw on mount and window resize.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => drawPeaks(canvas, peaks, `--wave-${color}`);
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [peaks, color]);

  const pct = duration > 0 ? Math.min(100, (at / duration) * 100) : 0;
  useEffect(() => {
    waveRef.current?.style.setProperty("--playhead", `${pct}%`);
  }, [pct]);

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      const other = otherRef.current;
      if (other && !other.paused) other.pause();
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
      <div className="wave" ref={waveRef} data-playing={playing ? "true" : undefined}>
        <canvas ref={canvasRef} role="img" aria-label={waveLabel} />
      </div>
      <div className="track-controls">
        <button
          type="button"
          className={playing ? "play-btn playing" : "play-btn"}
          aria-label={playing ? pauseLabel : playLabel}
          onClick={toggle}
        >
          {playing ? (
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><rect x="3" y="2" width="3.6" height="12" rx="1" /><rect x="9.4" y="2" width="3.6" height="12" rx="1" /></svg>
          ) : (
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.6a1 1 0 0 1 1.53-.85l8 5.4a1 1 0 0 1 0 1.7l-8 5.4A1 1 0 0 1 4 13.4z" /></svg>
          )}
        </button>
        <input
          className="track-seek"
          type="range"
          min={0}
          max={Math.max(duration, 0.1)}
          step={0.01}
          value={at}
          aria-label={seekLabel}
          onChange={(event) => {
            const value = Number(event.target.value);
            const el = audioRef.current;
            if (el) el.currentTime = value;
            setAt(value);
          }}
        />
      </div>
      <audio
        ref={(el) => {
          audioRef.current = el;
          if (color === "before") beforeStore.current = el;
          else afterStore.current = el;
        }}
        src={src}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setAt(0); }}
        onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
      />
    </div>
  );
}

/** The Audio Invert tool: every sample's sign flipped in this tab; nothing leaves the device. */
export function InvertTool({ t }: { t: UiStrings }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [done, setDone] = useState<Done | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [fileMeta, setFileMeta] = useState<{ name: string; size: number } | null>(null);
  const [over, setOver] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);

  const fileRef = useRef<File | null>(null);
  const resultUrlRef = useRef<string | null>(null);

  const working = phase === "working";
  const ready = phase === "done";

  function fail(text: string) {
    setPhase("error");
    setFailure(text);
  }

  async function run(file: File) {
    setFailure(null);
    setDone(null);
    setPhase("working");
    track("task_start", { lane: "device" });
    try {
      const decoded = await decodeOriginal(file);
      invertInPlace(decoded.channels);
      const blob = encodeWavFromBuffer(decoded.channels, decoded.sampleRate);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      const url = URL.createObjectURL(blob);
      resultUrlRef.current = url;
      const base = file.name.replace(/\.[^.]+$/, "").replace(/\s+/g, "-").slice(0, 60) || "inverted-audio";
      setDone({
        url,
        originalUrl: URL.createObjectURL(file),
        name: base + "-inverted.wav",
        duration: decoded.duration,
        channels: decoded.channels.length,
        sampleRate: decoded.sampleRate,
        peaks: decoded.peaks,
      });
      setPhase("done");
      track("task_complete", { lane: "device", dur_s: Math.round(decoded.duration) });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "too_large") fail(t.invErrorTooLarge);
      else if (code === "unsupported_format") fail(t.invErrorType);
      else fail(t.invErrorDecode);
      track("task_error", { reason: code || "decode_failed" });
    }
  }

  function acceptFile(file: File | null | undefined) {
    if (!file) return;
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    fileRef.current = file;
    setFileMeta({ name: file.name, size: file.size });
    setDone(null);
    setFailure(null);
    setPhase("idle");
  }

  function reset() {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    fileRef.current = null;
    setFileMeta(null);
    setDone(null);
    setFailure(null);
    setPhase("idle");
  }

  async function loadSample() {
    setSampleBusy(true);
    try {
      const file = makeSampleFile();
      acceptFile(file);
      await run(file);
    } catch {
      fail(t.invErrorDecode);
    } finally {
      setSampleBusy(false);
    }
  }

  const primaryLabel = working ? t.invWorking : ready ? t.invPrimaryAgain : fileMeta ? t.invPrimaryReady : t.invPrimaryNotReady;

  return (
    <div className="invert-tool bench" data-capability="invert-polarity" data-operation="invert" data-backend="wasm" data-state={phase === "done" ? "success" : phase} aria-busy={working || undefined}>
      <SiteEvents />
      <div
        className="bench-drop-zone"
        onDragOver={(event) => {
          event.preventDefault();
          if (!working) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!working) acceptFile(event.dataTransfer?.files?.[0]);
        }}
      >
        <Dropzone
          over={over}
          choose={fileMeta ? t.changeFile : t.chooseFile}
          file={
            <input
              type="file"
              className="bench-file-input"
              data-tool-input="source"
              accept="audio/*,video/mp4,video/webm,.mp3,.wav,.m4a,.aac,.flac,.ogg,.oga,.opus,.webm,.mp4,.mov"
              onChange={(event) => acceptFile(event.target.files?.[0])}
            />
          }
        >
          <div className="bench-drop-inner">
            <div className="bench-drop-icon" aria-hidden="true">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v12" />
                <path d="m7.5 7.5 4.5-4.5 4.5 4.5" />
                <path d="M4 17v2.2A1.8 1.8 0 0 0 5.8 21h12.4a1.8 1.8 0 0 0 1.8-1.8V17" />
              </svg>
            </div>
            <p className="bench-drop-title">{fileMeta ? t.fileLoaded : t.invDropTitle}</p>
            <p className="bench-drop-sub">{t.invDropSubtitle}</p>
            {fileMeta ? (
              <p className="file-chip">
                <strong>{fileMeta.name}</strong>
                <span>{(fileMeta.size / 1048576).toFixed(1)} MB</span>
              </p>
            ) : null}
          </div>
        </Dropzone>

        {!fileMeta && !working ? (
          <div className="bench-sample-row" data-product-demo="public-sample">
            <span className="demo-chip" aria-hidden="true">Demo</span>
            <button
              type="button"
              className="sample-btn"
              data-shipsite-sample=""
              data-demo-sample=""
              disabled={sampleBusy}
              onClick={() => { void loadSample(); }}
            >
              {sampleBusy ? t.invSampleBusy : t.invSampleLabel}
            </button>
          </div>
        ) : null}
      </div>

      <div className="ss-tool-body">
        <div className="capability-actions ss-tool-part">
          <PrimaryAction
            className="bench-primary"
            data-tool-primary=""
            aria-disabled={!fileMeta || working ? "true" : undefined}
            aria-busy={working ? "true" : undefined}
            hint={!fileMeta && !working ? t.invPrimaryNotReady : failure || undefined}
            onClick={() => { if (fileRef.current && !working) void run(fileRef.current); }}
          >
            {primaryLabel}
          </PrimaryAction>
          <p className="hint">{t.invPrivacy}</p>
        </div>
      </div>

      {failure ? (
        <p className="tool-error" role="alert" data-error="decode_failed">{failure}</p>
      ) : null}

      {ready && done ? (
        <div className="tool-output" data-tool-output="" data-shipsite-result="">
          <h3 className="result-title">{t.invResultTitle}</h3>
          <p className="result-note">{t.invSameLoudness}</p>
          <div className="tracks">
            <Track
              label={t.invOriginalLabel}
              waveLabel={t.invWaveOriginal}
              playLabel={t.invPlayOriginal}
              pauseLabel={t.pause}
              seekLabel={t.seek}
              peaks={done.peaks}
              src={done.originalUrl}
              duration={done.duration}
              color="before"
              otherRef={afterStore}
            />
            <Track
              label={t.invInvertedLabel}
              waveLabel={t.invWaveInverted}
              playLabel={t.invPlayInverted}
              pauseLabel={t.pause}
              seekLabel={t.seek}
              peaks={done.peaks}
              src={done.url}
              duration={done.duration}
              color="after"
              otherRef={beforeStore}
            />
          </div>
          <dl className="result-stats">
            <div><dt>{t.statLength}</dt><dd>{formatTime(done.duration)}</dd></div>
            <div><dt>{t.fileChannels}</dt><dd>{done.channels}</dd></div>
            <div><dt>{t.statFormat}</dt><dd>{Math.round(done.sampleRate / 100) / 10} kHz WAV</dd></div>
          </dl>
          <div className="result-actions">
            <a className="ss-primary" href={done.url} download={done.name} data-download="wav">{t.invDownload}</a>
            <button type="button" className="ss-secondary" onClick={reset}>{t.reset}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
