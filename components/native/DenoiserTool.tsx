"use client";

import { useEffect, useRef, useState } from "react";
import { Dropzone, PrimaryAction } from "../Layout";
import { SiteEvents } from "../SiteEvents";
import { decodeToMono48k, encodeWav16, formatTime, makeNoisySampleFile, TARGET_RATE } from "../../lib/denoise-client";
import { formatMessage } from "../../lib/ui-strings";
import { track } from "../../lib/shipsite-events";
import type { UiStrings } from "../../lib/ui-strings";

/** Accept anything a voice recording arrives as, up to 100 MB. */
const MAX_BYTES = 100 * 1024 * 1024;
const FILE_EXTS = /\.(mp3|wav|m4a|aac|flac|ogg|oga|opus|webm|mp4|mov|aif|aiff)$/i;

type Phase = "idle" | "working" | "done" | "error";
type Stage = "read" | "model" | "denoise" | "write";
type Work = { stage: Stage; percent: number; elapsedMs: number };
type Done = {
  url: string;
  name: string;
  duration: number;
  peaksBefore: Float32Array;
  peaksAfter: Float32Array;
  noiseDb: number;
  elapsedMs: number;
};
type Failure = { code: string; text: string };

type WorkerMessage = {
  type: "progress" | "done" | "error" | "cancelled";
  jobId: number;
  ratio?: number;
  elapsedMs?: number;
  samples?: ArrayBuffer;
  peaksAfter?: ArrayBuffer;
  noiseDb?: number;
  message?: string;
};

function rmsOf(values: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) sum += values[i] * values[i];
  return Math.sqrt(sum / (values.length || 1));
}

/** The dB number shown in the result comes from the worker (see
 *  public/workers/denoise-worker.js): it holds the input samples — the page
 *  receives them back only as a transferred buffer — and measures the noise
 *  floor (10th-percentile frame RMS) of input and output. */

/** One waveform drawn from the tool's own peak buckets; the playhead rides on --playhead. */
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

type TrackProps = {
  label: string;
  waveLabel: string;
  play: string;
  pause: string;
  seek: string;
  peaks: Float32Array;
  src: string;
  duration: number;
  color: "before" | "after";
  which: "before" | "after";
  registerPlayer: (el: HTMLAudioElement | null) => void;
  claimPlay: () => void;
  /** The visitor's first touch on this track after the result: play or adjust. */
  onFirstUse: (next: "play" | "adjust") => void;
};

/** One before/after track: waveform, play/pause toggle and a seek bar that moves the position. */
function Track({ label, waveLabel, play, pause, seek, peaks, src, duration, color, which, registerPlayer, claimPlay, onFirstUse }: TrackProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveRef = useRef<HTMLDivElement | null>(null);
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

  const pct = duration > 0 ? Math.min(100, (at / duration) * 100) : 0;
  useEffect(() => {
    waveRef.current?.style.setProperty("--playhead", `${pct}%`);
  }, [pct]);

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      claimPlay();
      onFirstUse("play");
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
          aria-label={playing ? pause : play}
          data-play-before={which === "before" ? "" : undefined}
          data-play-after={which === "after" ? "" : undefined}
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
          aria-label={seek}
          onChange={(event) => {
            onFirstUse("adjust");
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
          registerPlayer(el);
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

/** The site's one tool: RNNoise runs in this tab; the file never leaves the device. */
export function DenoiserTool({ t }: { t: UiStrings }) {
  const [phase, setPhase] = useState<Phase>("idle");
  // tool_job is reported once per job, at the first thing the visitor does after the result or the failure.
  const jobReportedRef = useRef(false);
  const [work, setWork] = useState<Work | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [fileMeta, setFileMeta] = useState<{ name: string; size: number } | null>(null);
  // The chosen input's name lives in a ref so the worker-message handler can
  // name the download after it without re-binding on every file change.
  const inputNameRef = useRef<string | null>(null);
  const [over, setOver] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  // Renders the sample marker on the sample control and on a sample run's
  // result, so sample exports and results sit outside the customer totals.
  const [sampleRun, setSampleRun] = useState(false);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [peaksBefore, setPeaksBefore] = useState<Float32Array | null>(null);
  const [strength, setStrength] = useState(1);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<File | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef(0);
  const runRef = useRef<{ rmsBefore: number; duration: number } | null>(null);
  const peaksBeforeRef = useRef<Float32Array | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const playersRef = useRef<{ before: HTMLAudioElement | null; after: HTMLAudioElement | null }>({ before: null, after: null });
  // Was this run started from the built-in noisy sample? Needed on task_complete.
  const sampleRunRef = useRef(false);

  const working = phase === "working";

  function fail(text: string, code: string) {
    setPhase("error");
    setFailure({ code, text });
    setWork(null);
  }

  useEffect(() => {
    const worker = new Worker("/workers/denoise-worker.js", { type: "module" });
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if (!msg || msg.jobId !== jobIdRef.current) return;
      if (msg.type === "progress") {
        setWork({
          stage: "denoise",
          percent: Math.min(99, Math.max(1, Math.round((msg.ratio ?? 0) * 100))),
          elapsedMs: msg.elapsedMs ?? 0,
        });
        return;
      }
      if (msg.type === "done") {
        const run = runRef.current;
        const before = peaksBeforeRef.current;
        if (!run || !before || !msg.samples || !msg.peaksAfter) {
          fail(t.errorUnknown, "runtime_error");
          return;
        }
        const after = new Float32Array(msg.samples);
        const peaksAfter = new Float32Array(msg.peaksAfter);
        const db = typeof msg.noiseDb === "number" && Number.isFinite(msg.noiseDb) ? msg.noiseDb : 0;
        setWork({ stage: "write", percent: 100, elapsedMs: msg.elapsedMs ?? 0 });
        requestAnimationFrame(() => {
          const blob = encodeWav16(after, TARGET_RATE);
          if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
          const url = URL.createObjectURL(blob);
          resultUrlRef.current = url;
          const raw = inputNameRef.current || "";
          const base = raw.replace(/\.[^.]+$/, "").replace(/\s+/g, "-").slice(0, 60) || "cleaned-recording";
          setDone({
            url,
            name: base + "-cleaned.wav",
            duration: run.duration,
            peaksBefore: before,
            peaksAfter,
            noiseDb: db,
            elapsedMs: msg.elapsedMs ?? 0,
          });
          setWork(null);
          setPhase("done");
          track("task_complete", {
            lane: "device",
            sample: sampleRunRef.current,
            ms: Math.round(msg.elapsedMs ?? 0),
            dur_s: Math.round(run.duration),
          });
        });
        return;
      }
      if (msg.type === "error") fail(msg.message || t.errorUnknown, "model_failed");
    };
    worker.onerror = () => fail(t.errorModel, "model_failed");
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  async function start(isSample = false) {
    const file = fileRef.current;
    if (!file || working) return;
    setFailure(null);
    setDone(null);
    jobReportedRef.current = false;
    sampleRunRef.current = isSample;
    setSampleRun(isSample);
    setPhase("working");
    track("task_start", { lane: "device", sample: isSample });
    setWork({ stage: "read", percent: 0, elapsedMs: 0 });
    try {
      const decoded = await decodeToMono48k(file);
      runRef.current = { rmsBefore: rmsOf(decoded.samples), duration: decoded.duration };
      peaksBeforeRef.current = decoded.peaksBefore;
      setPeaksBefore(decoded.peaksBefore);
      setWork({ stage: "model", percent: 0, elapsedMs: 0 });
      const job = (jobIdRef.current += 1);
      const buffer = decoded.samples.buffer;
      workerRef.current?.postMessage({ type: "denoise", jobId: job, strength, samples: buffer }, [buffer]);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "too_large") fail(t.errorTooLarge, "too_large");
      else if (code === "unsupported_format") fail(t.errorType, "unsupported_format");
      else fail(t.errorDecode, "decode_failed");
    }
  }

  /** tool_job: once per job, at the first thing the visitor does after the result or the failure. */
  function reportJob(next: "play" | "adjust" | "download" | "retry" | "another" | "leave") {
    if (jobReportedRef.current) return;
    if (phase !== "done" && phase !== "error") return;
    jobReportedRef.current = true;
    const props: Record<string, string | number | boolean> = { next, lane: "device" };
    if (phase === "error" && failure) {
      props.outcome = "error";
      props.reason = failure.code;
    } else if (phase === "done" && done) {
      props.outcome = "ok";
      props.ms = Math.round(done.elapsedMs);
      props.dur_s = Math.round(done.duration);
      props.noise_db = Math.round(done.noiseDb);
      const fmt = (inputNameRef.current ?? "").match(/\.([a-z0-9]+)$/i)?.[1];
      if (fmt) props.fmt = fmt.toLowerCase().slice(0, 8);
    }
    track("tool_job", props);
  }

  useEffect(() => {
    if (phase !== "done" && phase !== "error") return;
    const onHide = () => reportJob("leave");
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  function acceptFile(file: File | null | undefined) {
    if (!file || working) return;
    jobReportedRef.current = false;
    reportJob("another");
    setFailure(null);
    if (file.size > MAX_BYTES) {
      fail(t.errorTooLarge, "too_large");
      return;
    }
    const playable = /^audio\//.test(file.type) || /^video\//.test(file.type) || FILE_EXTS.test(file.name);
    if (!playable) {
      fail(t.errorType, "unsupported_format");
      return;
    }
    fileRef.current = file;
    setFileMeta({ name: file.name, size: file.size });
    inputNameRef.current = file.name;
    setSampleRun(false);
    setDone(null);
    setPeaksBefore(null);
    peaksBeforeRef.current = null;
    runRef.current = null;
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setSourceUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setWork(null);
    setPhase("idle");
  }

  function reset() {
    if (working) return;
    reportJob("retry");
    fileRef.current = null;
    setFileMeta(null);
    inputNameRef.current = null;
    setDone(null);
    setFailure(null);
    setPeaksBefore(null);
    peaksBeforeRef.current = null;
    runRef.current = null;
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setSourceUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setWork(null);
    setPhase("idle");
    if (inputRef.current) inputRef.current.value = "";
  }

  function onPrimary() {
    if (working) return;
    if (!fileMeta) {
      inputRef.current?.click();
      return;
    }
    void start();
  }

  /** The secondary entry: a noisy sample made in the browser, through the
   * same pipeline as an uploaded file. No upload, no sign-up, no paid tier. */
  async function loadSample() {
    if (working || sampleBusy) return;
    setSampleBusy(true);
    setFailure(null);
    try {
      acceptFile(makeNoisySampleFile());
      await start(true);
    } catch {
      fail(t.errorSample, "sample_failed");
    } finally {
      setSampleBusy(false);
    }
  }

  const stageLabel = (stage: Stage) =>
    stage === "read" ? t.stageRead : stage === "model" ? t.stageModel : stage === "denoise" ? t.stageDenoise : t.stageWrite;

  const primaryLabel = working && work
    ? formatMessage(t.primaryWorking, { percent: String(work.percent) })
    : phase === "error"
      ? t.primaryRetry
      : !fileMeta
        ? t.chooseFile
        : t.primaryReady;

  const noiseLabel = done && done.noiseDb >= 0.1 ? `−${done.noiseDb.toFixed(1)} dB` : "0.0 dB";

  return (
    <section
      className="bench"
      data-capability="denoise-audio"
      data-operation="remove-noise"
      data-backend="wasm"
      data-state={phase}
      data-error={phase === "error" ? failure?.code : undefined}
    >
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
              ref={inputRef}
              type="file"
              className="bench-file-input"
              data-tool-input="source"
              accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.oga,.opus,.webm,.mp4,.mov"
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
            <p className="bench-drop-title">{fileMeta ? t.fileLoaded : t.dropTitle}</p>
            <p className="bench-drop-sub">{t.dropSubtitle}</p>
            {fileMeta ? (
              <p className="file-chip">
                <strong>{fileMeta.name}</strong>
                <span>{(fileMeta.size / 1048576).toFixed(1)} MB</span>
              </p>
            ) : null}
          </div>
        </Dropzone>

        {!fileMeta && !working ? (
          <div className="bench-sample-row" data-shipsite-demo="">
            <span className="demo-chip" aria-hidden="true">Demo</span>
            <button
              type="button"
              className="sample-btn"
              data-shipsite-sample=""
              data-shipsite-example=""
              data-shipsite-example-credit="denoise-audio"
              disabled={sampleBusy}
              onClick={() => {
                void loadSample();
              }}
            >
              {sampleBusy ? t.sampleBusy : t.sampleLabel}
            </button>
            <p className="hint">{t.sampleHint}</p>
          </div>
        ) : null}

        <div className="ss-tool-body">
        <div className="capability-actions ss-tool-part">
          <div className="strength-row" data-tool-input="ns">
            <label className="strength-label" htmlFor="bench-strength">{t.strengthLabel}</label>
            <input
              id="bench-strength"
              className="strength-slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={strength}
              onChange={(event) => setStrength(Number(event.target.value))}
              aria-valuetext={`${Math.round(strength * 100)}%`}
            />
            <output className="strength-value" htmlFor="bench-strength">{Math.round(strength * 100)}%</output>
            <p className="hint strength-hint">{t.strengthHelp}</p>
          </div>
          </div>
          <PrimaryAction
            className="bench-primary"
            data-tool-primary=""
            aria-disabled={!fileMeta || working ? "true" : undefined}
            aria-busy={working ? "true" : undefined}
            hint={failure ? failure.text : undefined}
            onClick={onPrimary}
          >
            {primaryLabel}
          </PrimaryAction>
          <p className="hint">{t.privacyLine}</p>
          <p className="hint model">{t.modelNote}</p>
        </div>
      </div>

      <div
        className="tool-output"
        data-tool-output=""
        data-state={phase === "done" ? "success" : phase === "error" ? "error" : working ? "working" : "idle"}
      >
        {working && work ? (
          <div className="working-panel">
            <p className="stage-line">
              {stageLabel(work.stage)}
              {work.elapsedMs > 0 ? <span> · {formatTime(work.elapsedMs / 1000)}</span> : null}
            </p>
            <div className="bar" role="progressbar" aria-label={t.progressLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={work.percent}>
              <div className="bar-fill" style={{ width: `${work.percent}%` }} />
            </div>
          </div>
        ) : null}
        {phase === "error" && failure && failure.code !== "too_large" && failure.code !== "unsupported_format" ? (
          <p className="err" role="alert">
            {failure.text}
          </p>
        ) : null}
        {done && sourceUrl ? (
          <div className="result" data-shipsite-sample={sampleRun ? "" : undefined}>
            <div className="result-answer">
              <strong>{t.resultTitle}</strong>
              <span>{t.resultStateDone}</span>
            </div>
            <div className="tracks">
              <Track
                which="before"
                color="before"
                onFirstUse={reportJob}
                label={t.beforeLabel}
                waveLabel={t.waveformOriginal}
                play={t.playOriginal}
                pause={t.pause}
                seek={t.seek}
                peaks={done.peaksBefore}
                src={sourceUrl}
                duration={done.duration}
                registerPlayer={(el) => {
                  playersRef.current.before = el;
                }}
                claimPlay={() => {
                  const el = playersRef.current.after;
                  if (el && !el.paused) el.pause();
                }}
              />
              <Track
                which="after"
                color="after"
                onFirstUse={reportJob}
                label={t.afterLabel}
                waveLabel={t.waveformCleaned}
                play={t.playCleaned}
                pause={t.pause}
                seek={t.seek}
                peaks={done.peaksAfter}
                src={done.url}
                duration={done.duration}
                registerPlayer={(el) => {
                  playersRef.current.after = el;
                }}
                claimPlay={() => {
                  const el = playersRef.current.before;
                  if (el && !el.paused) el.pause();
                }}
              />
            </div>
            <dl className="stats">
              <div>
                <dt>{t.statNoiseRemoved}</dt>
                <dd>{noiseLabel}</dd>
              </div>
              <div>
                <dt>{t.statLength}</dt>
                <dd>{formatTime(done.duration)}</dd>
              </div>
              <div>
                <dt>{t.statFormat}</dt>
                <dd>{t.statFormatValue}</dd>
              </div>
              <div>
                <dt>{t.statSavedAs}</dt>
                <dd>{done.name}</dd>
              </div>
            </dl>
            <div className="result-foot">
              <a
                className="download ss-primary"
                href={done.url}
                download={done.name}
                onClick={() => {
                  reportJob("download");
                  track("export", { format: "wav", lane: "device", sample: sampleRunRef.current });
                }}
              >
                {t.download}
              </a>
              <button type="button" className="quiet-reset" onClick={reset}>
                {t.reset}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
