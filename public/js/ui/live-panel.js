/** Live Call Guard panel: wires LiveGuard events to the gauge, waveform, stepper and alerts. */

import { LiveGuard } from "../live.js";
import { el, markStepper, setGauge, speak } from "../result-view.js";
import { $ } from "./dom.js";

/** Draw the recent loudness history as a glowing bar waveform. */
function drawWave(canvas, levels, colour) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  const bars = 90;
  const gap = 2;
  const barWidth = width / bars - gap;
  const recent = levels.slice(-bars);
  ctx.fillStyle = colour;
  ctx.shadowColor = colour;
  ctx.shadowBlur = 8;
  for (let i = 0; i < bars; i += 1) {
    const level = recent[i - (bars - recent.length)] ?? 0;
    const h = Math.max(3, Math.min(1, level * 6) * (height - 10));
    const x = i * (barWidth + gap);
    ctx.fillRect(x, (height - h) / 2, barWidth, h);
  }
}

export function initLive() {
  const toggle = $("#live-toggle");
  const toggleLabel = $("#live-toggle-label");
  const alertBox = $("#live-alert");
  const meter = $("#live-meter");
  const gaugeEl = $("#live-gauge");
  const ring = $("#live-ring");
  const canvas = $("#live-wave");
  const waveColours = { safe: "#6fbf9f", caution: "#e0a030", high: "#e07a45", danger: "#e5534b" };
  let waveColour = waveColours.safe;
  let frame = 0;

  const guard = new LiveGuard({
    onStatus: (message) => {
      $("#live-status").textContent = message;
    },
    onUpdate: (s) => {
      setGauge(gaugeEl, ring, s.score);
      waveColour = waveColours[s.stage.id];
      meter.setAttribute("aria-valuenow", String(s.score));
      meter.setAttribute("aria-valuetext", `${s.score} out of 100, ${s.stage.label}`);
      $("#live-score").textContent = String(s.score);
      $("#live-stage").textContent = s.stage.label;
      $("#live-script").textContent = s.scriptLabel;
      markStepper($("#live-steps"), s.scriptStage);
      $("#live-transcript").textContent = s.transcript || "Listening…";
      $("#live-transcript").scrollTop = $("#live-transcript").scrollHeight;
      $("#live-voice").textContent = s.voice ? `${s.voice.synthetic_voice_likelihood}/100` : "waiting for AI…";
      $("#live-voice-notes").replaceChildren(...(s.voice?.observations ?? []).map((o) => el("li", {}, o)));
      $("#live-rhythm").textContent = !s.rhythm.enoughSpeech
        ? "collecting…"
        : s.rhythm.steady
          ? "Unusually steady"
          : "natural pauses";
    },
    onAlert: (s) => {
      alertBox.textContent = `Warning: this call looks like a scam (${s.score}/100). Hang up now. Do not pay or share any OTP.`;
      alertBox.hidden = false;
      navigator.vibrate?.([400, 200, 400, 200, 400]);
      speak("Warning. This call looks like a scam. Hang up now. Do not pay or share your O T P.");
    },
  });

  const animate = () => {
    drawWave(canvas, guard.levels, waveColour);
    if (guard.running) frame = requestAnimationFrame(animate);
  };
  drawWave(canvas, [], waveColour);

  toggle.addEventListener("click", async () => {
    if (guard.running) {
      guard.stop();
      cancelAnimationFrame(frame);
      toggle.setAttribute("aria-pressed", "false");
      toggleLabel.textContent = "Start listening";
      return;
    }
    try {
      alertBox.hidden = true;
      await guard.start();
      toggle.setAttribute("aria-pressed", "true");
      toggleLabel.textContent = "Stop listening";
      frame = requestAnimationFrame(animate);
    } catch (error) {
      $("#live-status").textContent =
        error.name === "NotAllowedError" ? "Microphone permission was denied. Allow it in your browser settings and try again." : error.message;
    }
  });
}
