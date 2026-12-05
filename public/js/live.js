/**
 * Live Call Guard: listens to a call played on speaker (through this device's
 * microphone) and updates the scam risk while the caller talks.
 *
 * Three layers run together:
 *  1. Live transcript (browser speech recognition) -> Offline Shield rules, instantly.
 *  2. Every CHUNK_MS, the last audio chunk is sent to the AI for transcript,
 *     scam-script stage and synthetic-voice signs.
 *  3. A speech-rhythm monitor (Web Audio) flags unnaturally steady, pause-free
 *     speech - one of the signs of machine-generated voices.
 *
 * We never intercept calls or network traffic: that is impossible for encrypted
 * WhatsApp/Telegram calls and illegal. We only hear what the speaker plays aloud.
 */

import { analyzeWithAI } from "./api.js";
import { toSpeechWav } from "./audio.js";
import { analyzeOffline } from "./rules.js";
import { clampScore, laterStage, SCRIPT_STAGE_LABELS as SCRIPT_LABELS, scriptStageFromSignals, stageFor } from "./verdict.js";

const CHUNK_MS = 15000;
const ALERT_THRESHOLD = 70;
const FRAME_MS = 100;
const SILENCE_LEVEL = 0.02;
/** Skip AI calls for chunks with under ~1.5 s of speech: saves quota and battery. */
const MIN_SPEECH_FRAMES = 15;


/**
 * Speech-rhythm statistics from loudness frames (one RMS value per 100 ms).
 * Natural conversation has pauses and varying loudness; synthetic or
 * replayed scripted audio is often unusually steady.
 * @param {number[]} levels
 */
export function rhythmStats(levels, silence = SILENCE_LEVEL) {
  const speech = levels.filter((v) => v > silence);
  if (levels.length < 50 || speech.length < 30) {
    return { enoughSpeech: false, pauseRatio: 0, variation: 0, steady: false };
  }
  const pauseRatio = 1 - speech.length / levels.length;
  const mean = speech.reduce((a, b) => a + b, 0) / speech.length;
  const sd = Math.sqrt(speech.reduce((a, b) => a + (b - mean) ** 2, 0) / speech.length);
  const variation = mean > 0 ? sd / mean : 0;
  return { enoughSpeech: true, pauseRatio, variation, steady: pauseRatio < 0.08 && variation < 0.25 };
}

export class LiveGuard {
  /**
   * @param {{onUpdate: (state: object) => void, onAlert: (state: object) => void, onStatus: (msg: string) => void}} handlers
   */
  constructor(handlers, deps = {}) {
    this.handlers = handlers;
    this.running = false;
    // Session token: bumped on every start/stop so late AI replies from an
    // old session are discarded instead of updating a stopped guard.
    this.session = 0;
    this.inFlight = null; // AbortController of the one chunk being analysed
    this.encode = deps.encode ?? toSpeechWav;
    this.analyze = deps.analyze ?? analyzeWithAI;
    this.resetState();
  }

  resetState() {
    this.transcript = "";
    this.interim = "";
    this.aiScore = 0;
    this.voice = null;
    this.scriptStage = "none";
    this.levels = [];
    this.chunkSpeechFrames = 0;
    this.alerted = false;
  }

  get state() {
    const offline = analyzeOffline(`${this.transcript} ${this.interim}`);
    const score = clampScore(Math.max(offline.score === 5 ? 0 : offline.score, this.aiScore));
    const rhythm = rhythmStats(this.levels.slice(-600)); // last 60 s
    const scriptStage = laterStage(this.scriptStage, scriptStageFromSignals(offline.signals));
    return {
      score,
      scriptStage,
      stage: stageFor(score),
      scamType: offline.scamType,
      redFlags: offline.redFlags,
      transcript: `${this.transcript} ${this.interim}`.trim(),
      scriptLabel: SCRIPT_LABELS[scriptStage] ?? SCRIPT_LABELS.none,
      voice: this.voice,
      rhythm,
    };
  }

  emit() {
    const state = this.state;
    this.handlers.onUpdate(state);
    if (!this.alerted && state.score >= ALERT_THRESHOLD) {
      this.alerted = true;
      this.handlers.onAlert(state);
    }
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser cannot use the microphone. Try Chrome on a laptop or phone.");
    }
    this.resetState();
    this.session += 1;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
    this.running = true;
    this.startLevelMonitor();
    this.startRecognition();
    this.startChunkRecorder();
    this.handlers.onStatus("Listening… keep the call on speaker near this device.");
    this.emit();
  }

  stop() {
    this.running = false;
    this.session += 1;
    this.inFlight?.abort();
    this.inFlight = null;
    clearInterval(this.levelTimer);
    clearTimeout(this.chunkTimer);
    try {
      this.recognition?.stop();
    } catch {
      /* already stopped */
    }
    if (this.recorder?.state === "recording") this.recorder.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.audioCtx?.close();
    this.handlers.onStatus("Stopped. Microphone is off.");
  }

  startLevelMonitor() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new AudioCtx();
    const analyser = this.audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    this.audioCtx.createMediaStreamSource(this.stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    this.levelTimer = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const level = Math.sqrt(sum / data.length);
      this.levels.push(level);
      if (level > SILENCE_LEVEL) this.chunkSpeechFrames += 1;
      if (this.levels.length > 1200) this.levels.splice(0, 600);
    }, FRAME_MS);
  }

  startRecognition() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      this.handlers.onStatus("Live captions are not supported in this browser - using AI checks every 15 seconds.");
      return;
    }
    const recognition = new Recognition();
    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) this.transcript = `${this.transcript} ${text}`.trim().slice(-8000);
        else interim += text;
      }
      this.interim = interim;
      this.emit();
    };
    // Chrome stops recognition after silence; restart while we are running.
    recognition.onend = () => {
      if (this.running) {
        try {
          recognition.start();
        } catch {
          /* start() throws if already started */
        }
      }
    };
    recognition.onerror = () => {};
    this.recognition = recognition;
    recognition.start();
  }

  startChunkRecorder() {
    if (typeof MediaRecorder === "undefined") return;
    const record = () => {
      if (!this.running) return;
      const chunks = [];
      const recorder = new MediaRecorder(this.stream);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        const hadSpeech = this.chunkSpeechFrames >= MIN_SPEECH_FRAMES;
        this.chunkSpeechFrames = 0;
        if (hadSpeech) this.sendChunk(new Blob(chunks, { type: recorder.mimeType }));
        record(); // start the next self-contained chunk
      };
      recorder.start();
      this.recorder = recorder;
      this.chunkTimer = setTimeout(() => recorder.state === "recording" && recorder.stop(), CHUNK_MS);
    };
    record();
  }

  /**
   * Analyse one recorded chunk with the AI. Serialized: if the previous chunk
   * is still being analysed this one is skipped (the next chunk carries the
   * newer audio anyway), so requests never pile up on slow networks.
   * @returns {Promise<"sent"|"skipped"|"stale"|"failed">}
   */
  async sendChunk(blob) {
    if (!this.running || !blob.size || globalThis.navigator?.onLine === false) return "skipped";
    if (this.inFlight) return "skipped";
    const session = this.session;
    const controller = new AbortController();
    this.inFlight = controller;
    try {
      const wav = await this.encode(blob);
      const analysis = await this.analyze({
        text: this.transcript.slice(-1500),
        file: wav,
        fileName: "live-chunk.wav",
        mode: "live",
        signal: controller.signal,
      });
      if (session !== this.session || !this.running) return "stale";
      this.aiScore = Math.max(this.aiScore, clampScore(analysis.risk_score));
      this.scriptStage = laterStage(this.scriptStage, analysis.script_stage ?? "none");
      if (analysis.voice_signals) this.voice = analysis.voice_signals;
      if (!this.recognition && analysis.transcript) {
        this.transcript = `${this.transcript} ${analysis.transcript}`.trim().slice(-8000);
      }
      this.emit();
      return "sent";
    } catch (error) {
      if (session !== this.session || controller.signal.aborted) return "stale";
      this.handlers.onStatus(`Listening (offline rules only): ${error.message}`);
      return "failed";
    } finally {
      if (this.inFlight === controller) this.inFlight = null;
    }
  }
}
